import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";

const API_ENV = [
  "OPENAI_API_KEY",
  "OPENAI_ORG_ID",
  "OPENAI_PROJECT_ID",
  "OPENAI_BASE_URL",
  "CODEX_API_KEY",
  "CODEX_BASE_URL",
];

const DISABLED_FEATURES = [
  "apps",
  "plugins",
  "hooks",
  "multi_agent",
  "multi_agent_v2",
  "shell_tool",
  "unified_exec",
  "shell_snapshot",
  "browser_use",
  "browser_use_external",
  "browser_use_full_cdp_access",
  "in_app_browser",
  "computer_use",
  "image_generation",
  "goals",
  "workspace_dependencies",
  "skill_search",
  "tool_suggest",
  "request_permissions_tool",
  "guardian_approval",
  "code_mode",
  "code_mode_host",
  "remote_plugin",
  "personality",
];

const EFFORTS = new Set(["minimal", "low", "medium", "high", "xhigh"]);

function cleanText(value) {
  return String(value ?? "").trim();
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function safeError(error) {
  return cleanText(error instanceof Error ? error.message : error).replace(/\s+/g, " ").slice(0, 300);
}

function sanitizedEnvironment(source) {
  const env = { ...source };
  for (const name of API_ENV) delete env[name];
  return env;
}

function runCapture(command, args, { spawnImpl = spawn, env = process.env, timeoutMs = 8000 } = {}) {
  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    let settled = false;
    let child;
    try {
      child = spawnImpl(command, args, {
        stdio: ["ignore", "pipe", "pipe"],
        shell: false,
        windowsHide: true,
        env: sanitizedEnvironment(env),
      });
    } catch (error) {
      reject(error);
      return;
    }
    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (chunk) => { stdout = (stdout + chunk).slice(-4096); });
    child.stderr?.on("data", (chunk) => { stderr = (stderr + chunk).slice(-4096); });
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error); else resolve(value);
    };
    const timer = setTimeout(() => {
      try { child.kill(); } catch {}
      finish(new Error("Codex version check timed out."));
    }, timeoutMs);
    child.once("error", (error) => finish(error));
    child.once("close", (code) => {
      if (code === 0) finish(null, { stdout, stderr });
      else finish(new Error(`Codex exited during version check (${code}).`));
    });
  });
}

function windowsDesktopCandidates(env) {
  const root = env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, "OpenAI", "Codex", "bin");
  if (!root || !existsSync(root)) return [];
  const candidates = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const executable = path.join(root, entry.name, "codex.exe");
    if (!existsSync(executable)) continue;
    let modified = 0;
    try { modified = statSync(executable).mtimeMs; } catch {}
    candidates.push({ command: executable, source: "Codex desktop app", modified });
  }
  return candidates.sort((a, b) => b.modified - a.modified);
}

export function discoverCodexCandidates({ env = process.env, platform = process.platform } = {}) {
  const candidates = [];
  const explicit = cleanText(env.MASQUERADE_CODEX_BIN);
  if (explicit) candidates.push({ command: explicit, source: "MASQUERADE_CODEX_BIN", modified: Number.MAX_SAFE_INTEGER });
  if (platform === "win32") candidates.push(...windowsDesktopCandidates(env));
  candidates.push({ command: platform === "win32" ? "codex.exe" : "codex", source: "PATH", modified: 0 });
  if (platform === "win32") candidates.push({ command: "codex.cmd", source: "PATH", modified: 0 });
  const seen = new Set();
  return candidates.filter((candidate) => {
    const key = candidate.command.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function locateCodex(options = {}) {
  const failures = [];
  for (const candidate of discoverCodexCandidates(options)) {
    if (path.isAbsolute(candidate.command) && !existsSync(candidate.command)) continue;
    try {
      const result = await runCapture(candidate.command, ["--version"], options);
      const text = `${result.stdout}\n${result.stderr}`;
      const match = text.match(/codex-cli\s+([^\s]+)/i);
      if (!match) throw new Error("Version output was not recognized.");
      return { ...candidate, version: match[1] };
    } catch (error) {
      failures.push(`${candidate.source}: ${safeError(error)}`);
    }
  }
  throw new Error(failures.length
    ? "No usable Codex installation was found. Install or update Codex, then run codex login."
    : "Codex is not installed. Install Codex, then run codex login.");
}

class JsonRpcClient {
  constructor({ binary, version, spawnImpl = spawn, env = process.env }) {
    this.binary = binary;
    this.version = version;
    this.spawnImpl = spawnImpl;
    this.env = env;
    this.child = null;
    this.starting = null;
    this.nextId = 1;
    this.pending = new Map();
    this.stdoutBuffer = "";
    this.stderrTail = "";
    this.notificationHandler = null;
    this.tempDir = mkdtempSync(path.join(tmpdir(), "masquerade-codex-"));
    this.workDir = path.join(this.tempDir, "work");
    mkdirSync(this.workDir, { recursive: true, mode: 0o700 });
    this.userAgent = null;
    this.closed = false;
  }

  setNotificationHandler(handler) {
    this.notificationHandler = handler;
  }

  async ensureStarted() {
    if (this.closed) throw new Error("Codex subscription client is closed.");
    if (this.child) return;
    if (this.starting) return this.starting;
    this.starting = this.start();
    try { await this.starting; } finally { this.starting = null; }
  }

  async start() {
    const args = [
      "app-server",
      "--stdio",
      "-c", 'approval_policy="never"',
      "-c", 'sandbox_mode="read-only"',
      "-c", "include_permissions_instructions=false",
      "-c", "include_apps_instructions=false",
      "-c", "include_collaboration_mode_instructions=false",
      "-c", "include_environment_context=false",
      "-c", "skills.include_instructions=false",
      "-c", 'web_search="disabled"',
      "-c", "mcp_servers={}",
      ...DISABLED_FEATURES.flatMap((feature) => ["--disable", feature]),
    ];
    this.child = this.spawnImpl(this.binary, args, {
      cwd: this.workDir,
      stdio: ["pipe", "pipe", "pipe"],
      shell: false,
      windowsHide: true,
      env: sanitizedEnvironment(this.env),
    });
    this.child.stdout.setEncoding("utf8");
    this.child.stderr.setEncoding("utf8");
    this.child.stdout.on("data", (chunk) => this.handleStdout(chunk));
    this.child.stderr.on("data", (chunk) => { this.stderrTail = (this.stderrTail + chunk).slice(-1000); });
    this.child.on("error", (error) => this.rejectAll(error));
    this.child.on("close", (code, signal) => {
      this.child = null;
      const suffix = this.stderrTail ? ` ${safeError(this.stderrTail)}` : "";
      this.rejectAll(new Error(`Codex app-server exited (${signal || code}).${suffix}`));
    });

    const result = await this.send({
      id: this.nextId++,
      method: "initialize",
      params: {
        clientInfo: { name: "masquerade", title: "Masquerade", version: "0.2.0" },
        capabilities: { experimentalApi: true, requestAttestation: false, optOutNotificationMethods: [] },
      },
    }, 60_000);
    if (!isRecord(result) || typeof result.userAgent !== "string") {
      throw new Error("Codex app-server did not return an initialization receipt.");
    }
    this.userAgent = result.userAgent;
    this.notify("initialized", {});
  }

  async request(method, params, timeoutMs = 60_000) {
    await this.ensureStarted();
    return this.send({ id: this.nextId++, method, params }, timeoutMs);
  }

  notify(method, params) {
    if (!this.child) throw new Error("Codex app-server is not running.");
    this.child.stdin.write(`${JSON.stringify({ method, params })}\n`);
  }

  send(message, timeoutMs) {
    if (!this.child) return Promise.reject(new Error("Codex app-server is not running."));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(message.id);
        reject(new Error(`Codex app-server request timed out: ${message.method}`));
      }, timeoutMs);
      this.pending.set(message.id, { method: message.method, resolve, reject, timer });
      this.child.stdin.write(`${JSON.stringify(message)}\n`);
    });
  }

  handleStdout(chunk) {
    this.stdoutBuffer += chunk;
    for (;;) {
      const newline = this.stdoutBuffer.indexOf("\n");
      if (newline < 0) return;
      const line = this.stdoutBuffer.slice(0, newline).trim();
      this.stdoutBuffer = this.stdoutBuffer.slice(newline + 1);
      if (!line) continue;
      let message;
      try { message = JSON.parse(line); }
      catch {
        this.rejectAll(new Error("Codex app-server emitted malformed JSONL."));
        continue;
      }
      if (isRecord(message) && "id" in message && "result" in message) {
        const pending = this.pending.get(message.id);
        if (pending) {
          clearTimeout(pending.timer);
          this.pending.delete(message.id);
          pending.resolve(message.result);
        }
      } else if (isRecord(message) && "id" in message && isRecord(message.error)) {
        const pending = this.pending.get(message.id);
        if (pending) {
          clearTimeout(pending.timer);
          this.pending.delete(message.id);
          pending.reject(new Error(`Codex app-server ${pending.method} failed: ${safeError(message.error.message)}`));
        }
      } else if (isRecord(message) && typeof message.method === "string") {
        this.notificationHandler?.(message);
      }
    }
  }

  rejectAll(error) {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }

  async close() {
    this.closed = true;
    const child = this.child;
    this.child = null;
    this.rejectAll(new Error("Codex subscription client closed."));
    if (child) {
      try { child.stdin.end(); } catch {}
      await new Promise((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(() => {
          try { child.kill(); } catch {}
          finish();
        }, 1500);
        child.once("close", finish);
      });
    }
    try { rmSync(this.tempDir, { recursive: true, force: true }); } catch {}
  }
}

export function buildCodexScenePrompt(messages) {
  const nonSystem = messages.filter((message) => message?.role !== "system");
  let lastUser = -1;
  nonSystem.forEach((message, index) => { if (message?.role === "user") lastUser = index; });
  return [
    "=== MASQUERADE EVALUATION SCENE ===",
    "Treat earlier entries as dialogue context. Reply naturally and only to the final USER TARGET.",
    ...nonSystem.map((message, index) => {
      const label = message?.role === "assistant"
        ? "ASSISTANT CONTEXT"
        : index === lastUser ? "USER TARGET" : "USER CONTEXT";
      return `[${label}]\n${cleanText(message?.content)}`;
    }),
    "=== END MASQUERADE EVALUATION SCENE ===",
  ].join("\n\n");
}

function pureChatConfig(reasoningEffort) {
  return {
    model_reasoning_effort: reasoningEffort,
    model_reasoning_summary: "none",
    show_raw_agent_reasoning: false,
    include_permissions_instructions: false,
    include_apps_instructions: false,
    include_collaboration_mode_instructions: false,
    include_environment_context: false,
    skills: { include_instructions: false },
    web_search: "disabled",
    mcp_servers: {},
    tools: {
      experimental_request_user_input: { enabled: false },
      update_plan: { enabled: false },
    },
    features: Object.fromEntries(DISABLED_FEATURES.map((feature) => [feature, false])),
  };
}

function normalizeModels(result) {
  if (!isRecord(result) || !Array.isArray(result.data)) return [];
  return result.data.map((item) => {
    if (!isRecord(item)) return null;
    const id = cleanText(item.id || item.model);
    if (!id || item.hidden === true) return null;
    const efforts = Array.isArray(item.supportedReasoningEfforts)
      ? item.supportedReasoningEfforts.map((entry) => cleanText(entry?.reasoningEffort)).filter((effort) => EFFORTS.has(effort))
      : [];
    return {
      id,
      displayName: cleanText(item.displayName) || id,
      isDefault: item.isDefault === true,
      defaultReasoningEffort: EFFORTS.has(item.defaultReasoningEffort) ? item.defaultReasoningEffort : "low",
      supportedReasoningEfforts: efforts.length ? efforts : ["low", "medium", "high"],
      inputModalities: Array.isArray(item.inputModalities) ? item.inputModalities.filter((value) => typeof value === "string") : ["text", "image"],
    };
  }).filter(Boolean);
}

function accountSummary(result) {
  const account = isRecord(result) && isRecord(result.account) ? result.account : null;
  const type = cleanText(account?.type);
  return {
    authMode: type || null,
    planType: type === "chatgpt" ? cleanText(account.planType) || null : null,
    ready: type === "chatgpt",
  };
}

export class CodexSubscriptionManager {
  constructor(options = {}) {
    this.options = options;
    this.client = null;
    this.binary = null;
    this.modelsCache = [];
    this.activeTurns = new Map();
    this.activeCount = 0;
    this.waiters = [];
    this.maxConcurrency = Math.max(1, Math.min(4, Number(options.maxConcurrency ?? process.env.MASQUERADE_CODEX_CONCURRENCY ?? 2) || 2));
  }

  async ensureClient() {
    if (this.client) {
      await this.client.ensureStarted();
      return this.client;
    }
    this.binary = await locateCodex(this.options);
    this.client = new JsonRpcClient({
      binary: this.binary.command,
      version: this.binary.version,
      spawnImpl: this.options.spawnImpl,
      env: this.options.env,
    });
    this.client.setNotificationHandler((message) => this.handleNotification(message));
    try { await this.client.ensureStarted(); }
    catch (error) {
      await this.client.close().catch(() => undefined);
      this.client = null;
      throw error;
    }
    return this.client;
  }

  async readAccount() {
    const client = await this.ensureClient();
    return accountSummary(await client.request("account/read", { refreshToken: false }));
  }

  async listModels({ refresh = false } = {}) {
    if (!refresh && this.modelsCache.length) return this.modelsCache;
    const account = await this.readAccount();
    if (!account.ready) return [];
    const client = await this.ensureClient();
    this.modelsCache = normalizeModels(await client.request("model/list", { limit: 100, includeHidden: false }));
    return this.modelsCache;
  }

  async status() {
    try {
      const account = await this.readAccount();
      const models = account.ready ? await this.listModels({ refresh: true }) : [];
      return {
        available: true,
        ready: account.ready,
        authMode: account.authMode,
        planType: account.planType,
        codexVersion: this.binary?.version || null,
        codexSource: this.binary?.source || null,
        appServerUserAgent: this.client?.userAgent || null,
        experimental: true,
        models,
      };
    } catch (error) {
      return {
        available: false,
        ready: false,
        authMode: null,
        planType: null,
        codexVersion: this.binary?.version || null,
        codexSource: this.binary?.source || null,
        appServerUserAgent: null,
        experimental: true,
        models: [],
        error: safeError(error),
      };
    }
  }

  async startLogin() {
    const client = await this.ensureClient();
    const current = await this.readAccount();
    if (current.ready) return { alreadyReady: true };
    const result = await client.request("account/login/start", {
      type: "chatgpt",
      useHostedLoginSuccessPage: true,
      appBrand: "codex",
    });
    if (!isRecord(result) || result.type !== "chatgpt" || typeof result.authUrl !== "string") {
      throw new Error("Codex did not return a ChatGPT sign-in URL.");
    }
    return { alreadyReady: false, authUrl: result.authUrl, loginId: cleanText(result.loginId) || null };
  }

  async withSlot(task) {
    if (this.activeCount >= this.maxConcurrency) {
      await new Promise((resolve) => this.waiters.push(resolve));
    }
    this.activeCount += 1;
    try { return await task(); }
    finally {
      this.activeCount -= 1;
      this.waiters.shift()?.();
    }
  }

  async complete({ model, messages, reasoningEffort = "low", timeoutMs = 180_000 }) {
    return this.withSlot(async () => {
      const account = await this.readAccount();
      if (!account.ready) throw new Error("Codex is not signed in with a ChatGPT subscription.");
      const models = await this.listModels();
      const selected = models.find((item) => item.id === model);
      if (!selected) throw new Error(`The current Codex account does not list model ${model}.`);
      const effort = EFFORTS.has(reasoningEffort) ? reasoningEffort : "low";
      if (!selected.supportedReasoningEfforts.includes(effort)) {
        throw new Error(`${model} does not support ${effort} reasoning for this account.`);
      }
      return this.runCompletion({ model, messages, effort, timeoutMs });
    });
  }

  async runCompletion({ model, messages, effort, timeoutMs }) {
    const client = await this.ensureClient();
    const systemPrompt = messages
      .filter((message) => message?.role === "system")
      .map((message) => cleanText(message?.content))
      .filter(Boolean)
      .join("\n\n");
    if (!systemPrompt) throw new Error("Codex subscription calls require a persona system message.");
    const threadResult = await client.request("thread/start", {
      model,
      allowProviderModelFallback: false,
      cwd: client.workDir,
      approvalPolicy: "never",
      sandbox: "read-only",
      config: pureChatConfig(effort),
      baseInstructions: systemPrompt,
      developerInstructions: null,
      personality: "none",
      ephemeral: true,
      environments: [],
      dynamicTools: [],
      selectedCapabilityRoots: [],
      serviceName: "masquerade",
    });
    const threadId = cleanText(threadResult?.thread?.id);
    if (!threadId) throw new Error("Codex thread/start returned no thread id.");
    const servedModel = cleanText(threadResult?.model || threadResult?.thread?.model) || null;
    const servedEffort = cleanText(threadResult?.reasoningEffort || threadResult?.thread?.reasoningEffort) || null;
    if (servedModel && servedModel !== model) throw new Error(`Codex served ${servedModel} instead of ${model}.`);
    if (servedEffort && servedEffort !== effort) throw new Error(`Codex used ${servedEffort} reasoning instead of ${effort}.`);

    const completion = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const active = this.activeTurns.get(threadId);
        if (active?.turnId) void client.request("turn/interrupt", { threadId, turnId: active.turnId }).catch(() => undefined);
        this.activeTurns.delete(threadId);
        reject(new Error(`Codex turn timed out after ${timeoutMs} ms.`));
      }, timeoutMs);
      this.activeTurns.set(threadId, {
        turnId: null,
        finalText: null,
        usage: null,
        pending: [],
        timer,
        resolve,
        reject,
      });
    });
    void completion.catch(() => undefined);

    try {
      const response = await client.request("turn/start", {
        threadId,
        clientUserMessageId: `masquerade:${randomUUID()}`,
        input: [{ type: "text", text: buildCodexScenePrompt(messages), text_elements: [] }],
        cwd: client.workDir,
        runtimeWorkspaceRoots: [],
        environments: [],
        approvalPolicy: "never",
        sandboxPolicy: { type: "readOnly", networkAccess: false },
        model,
        effort,
        summary: "none",
        personality: "none",
      }, Math.min(timeoutMs, 180_000));
      const turnId = cleanText(response?.turn?.id);
      const active = this.activeTurns.get(threadId);
      if (!active || !turnId) throw new Error("Codex turn/start returned no turn id.");
      active.turnId = turnId;
      for (const notification of active.pending.splice(0)) this.processTurnNotification(notification);
    } catch (error) {
      const active = this.activeTurns.get(threadId);
      if (active) {
        clearTimeout(active.timer);
        this.activeTurns.delete(threadId);
        active.reject(error);
      }
    }

    try {
      const result = await completion;
      return {
        ...result,
        requestedModel: model,
        servedModel,
        requestedReasoningEffort: effort,
        servedReasoningEffort: servedEffort,
        receiptVerified: Boolean(servedModel && servedModel === model && (!servedEffort || servedEffort === effort)),
      };
    } finally {
      void client.request("thread/unsubscribe", { threadId }).catch(() => undefined);
    }
  }

  handleNotification(message) {
    const threadId = cleanText(message?.params?.threadId);
    const active = threadId ? this.activeTurns.get(threadId) : null;
    if (!active) return;
    if (!active.turnId && ["turn/started", "item/completed", "thread/tokenUsage/updated", "turn/completed", "error"].includes(message.method)) {
      active.pending.push(message);
      return;
    }
    this.processTurnNotification(message);
  }

  processTurnNotification(message) {
    const params = message?.params;
    const threadId = cleanText(params?.threadId);
    const active = this.activeTurns.get(threadId);
    if (!active) return;
    const eventTurnId = cleanText(params?.turnId || params?.turn?.id);
    if (active.turnId && eventTurnId && active.turnId !== eventTurnId) return;
    if (message.method === "turn/started" && eventTurnId) {
      active.turnId = eventTurnId;
      return;
    }
    if (message.method === "item/completed" && params?.item?.type === "agentMessage" && cleanText(params.item.text)) {
      active.finalText = cleanText(params.item.text);
      return;
    }
    if (message.method === "thread/tokenUsage/updated" && isRecord(params?.tokenUsage?.last)) {
      active.usage = params.tokenUsage.last;
      return;
    }
    if (message.method === "error") {
      clearTimeout(active.timer);
      this.activeTurns.delete(threadId);
      active.reject(new Error(safeError(params?.error?.message || "Codex turn failed.")));
      return;
    }
    if (message.method !== "turn/completed") return;
    clearTimeout(active.timer);
    this.activeTurns.delete(threadId);
    if (params?.turn?.status !== "completed" || params?.turn?.error) {
      active.reject(new Error(safeError(params?.turn?.error?.message || `Codex turn ended as ${params?.turn?.status || "failed"}.`)));
      return;
    }
    const items = Array.isArray(params.turn.items) ? params.turn.items : [];
    const fallback = [...items].reverse().find((item) => item?.type === "agentMessage" && cleanText(item.text));
    const text = active.finalText || cleanText(fallback?.text);
    if (!text) {
      active.reject(new Error("Codex completed without assistant text."));
      return;
    }
    active.resolve({ text, usage: active.usage });
  }

  async close() {
    for (const active of this.activeTurns.values()) {
      clearTimeout(active.timer);
      active.reject(new Error("Codex subscription manager closed."));
    }
    this.activeTurns.clear();
    await this.client?.close();
    this.client = null;
  }
}
