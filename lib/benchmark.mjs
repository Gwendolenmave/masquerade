import { assembleCase } from "./prompt.mjs";
import { callProvider } from "./provider.mjs";
import { clampInteger, clampNumber, cleanText, makeId, sha256, shuffled, stableStringify } from "./util.mjs";

const VALID_SCORES = new Set([0, 2, 3, 4, 5]);
const VALID_PROFILES = new Set([
  "core",
  "core+intimacy",
]);
const VALID_PROVIDER_KINDS = new Set(["api", "codex-subscription"]);
const VALID_REASONING_EFFORTS = new Set(["minimal", "low", "medium", "high", "xhigh"]);

function normalizeProvider(provider, index) {
  const kind = VALID_PROVIDER_KINDS.has(provider.kind) ? provider.kind : "api";
  const model = cleanText(provider.model);
  const baseUrl = kind === "codex-subscription" ? "codex-subscription://local" : cleanText(provider.baseUrl);
  if (!model || !baseUrl) throw new Error(`Candidate ${index + 1} needs a base URL and model.`);
  return {
    kind,
    label: cleanText(provider.label) || `Candidate ${index + 1}`,
    baseUrl,
    model,
    apiKey: cleanText(provider.apiKey),
  };
}

function normalizeCase(caseItem, index) {
  const target = cleanText(caseItem.target);
  if (!target) throw new Error(`Case ${index + 1} has no target message.`);
  const profile = VALID_PROFILES.has(caseItem.profile) ? caseItem.profile : "core";
  return {
    id: cleanText(caseItem.id) || `case-${String(index + 1).padStart(3, "0")}`,
    sourceMessageId: cleanText(caseItem.sourceMessageId) || null,
    sourceSha256: cleanText(caseItem.sourceSha256) || null,
    target,
    context: Array.isArray(caseItem.context) ? caseItem.context : [],
    reference: cleanText(caseItem.reference) || null,
    profile,
    tags: Array.isArray(caseItem.tags) ? caseItem.tags.map(cleanText).filter(Boolean) : [],
  };
}

async function mapWithConcurrency(tasks, limit, worker) {
  const results = new Array(tasks.length);
  let cursor = 0;
  async function lane() {
    while (cursor < tasks.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(tasks[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, lane));
  return results;
}

export function blindView(session) {
  return {
    schemaVersion: session.schemaVersion,
    id: session.id,
    createdAt: session.createdAt,
    status: session.status,
    controls: session.controls,
    persona: session.persona,
    candidateIds: session.candidateIds,
    cases: session.cases.map((caseItem) => ({
      id: caseItem.id,
      target: caseItem.target,
      context: caseItem.context,
      profile: caseItem.profile,
      tags: caseItem.tags,
      promptSha256: caseItem.promptSha256,
      messagesSha256: caseItem.messagesSha256,
      contextTurnCount: caseItem.contextTurnCount,
      responses: caseItem.responses.map((response) => ({
        candidateId: response.candidateId,
        status: response.status,
        text: response.status === "success" ? response.text : "",
        error: response.status === "success" ? null : "Candidate call failed.",
      })),
      ratings: caseItem.ratings,
    })),
    progress: ratingProgress(session),
  };
}

export function ratingProgress(session) {
  let required = 0;
  let completed = 0;
  for (const caseItem of session.cases) {
    for (const response of caseItem.responses) {
      if (response.status !== "success") continue;
      required += 1;
      if (VALID_SCORES.has(caseItem.ratings?.[response.candidateId]?.score)) completed += 1;
    }
  }
  return { required, completed, readyToReveal: required === completed };
}

export async function runBenchmark({ personaFiles, cases, providers, settings = {}, store, codexSubscription, fetchImpl = fetch }) {
  if (!Array.isArray(providers) || providers.length < 2 || providers.length > 8) {
    throw new Error("Choose between two and eight candidates.");
  }
  if (!Array.isArray(cases) || !cases.length || cases.length > 30) {
    throw new Error("Choose between one and thirty cases.");
  }

  const runtimeProviders = providers.map(normalizeProvider);
  const normalizedCases = cases.map(normalizeCase);
  const controls = {
    temperature: clampNumber(settings.temperature, 0.7, 0, 2),
    maxTokens: clampInteger(settings.maxTokens, 700, 32, 8192),
    timeoutMs: clampInteger(settings.timeoutMs, 60000, 1000, 180000),
    contextLimit: 10,
    concurrency: clampInteger(settings.concurrency, 4, 1, 8),
    codexReasoningEffort: VALID_REASONING_EFFORTS.has(settings.codexReasoningEffort) ? settings.codexReasoningEffort : "low",
  };

  const sessionId = makeId("session");
  const candidateOrder = shuffled(runtimeProviders.map((provider, providerIndex) => ({ provider, providerIndex })));
  const candidateMap = {};
  const runtimeMap = new Map();
  const candidateIds = [];
  candidateOrder.forEach(({ provider }, index) => {
    const candidateId = `candidate-${String(index + 1).padStart(2, "0")}`;
    candidateIds.push(candidateId);
    runtimeMap.set(candidateId, provider);
    candidateMap[candidateId] = {
      label: provider.label,
      kind: provider.kind,
      baseUrl: provider.baseUrl,
      requestedModel: provider.model,
      controlTransport: provider.kind === "codex-subscription" ? "codex-app-server" : "chat-completions",
    };
  });

  const persona = personaFiles.map((file) => ({
    name: cleanText(file.name),
    role: cleanText(file.role),
    sha256: sha256(cleanText(file.content)),
  }));
  const preparedCases = normalizedCases.map((caseItem) => {
    const assembled = assembleCase({ caseItem, personaFiles, contextLimit: controls.contextLimit });
    return {
      ...caseItem,
      promptSha256: assembled.promptSha256,
      promptSections: assembled.sections,
      messagesSha256: assembled.messagesSha256,
      contextTurnCount: assembled.contextTurnCount,
      assembledMessages: assembled.messages,
      responses: [],
      ratings: {},
    };
  });

  const tasks = preparedCases.flatMap((caseItem, caseIndex) => candidateIds.map((candidateId) => ({
    caseIndex,
    candidateId,
    messages: caseItem.assembledMessages,
  })));
  const outputs = await mapWithConcurrency(tasks, controls.concurrency, async (task) => {
    const provider = runtimeMap.get(task.candidateId);
    const result = await callProvider({
      provider,
      messages: task.messages,
      temperature: controls.temperature,
      maxTokens: controls.maxTokens,
      timeoutMs: controls.timeoutMs,
      reasoningEffort: controls.codexReasoningEffort,
      codexSubscription,
      fetchImpl,
    });
    return { ...task, result };
  });
  for (const output of outputs) {
    preparedCases[output.caseIndex].responses.push({ candidateId: output.candidateId, ...output.result });
  }
  for (const caseItem of preparedCases) {
    caseItem.responses.sort((a, b) => candidateIds.indexOf(a.candidateId) - candidateIds.indexOf(b.candidateId));
  }

  const session = {
    schemaVersion: "masquerade-session/v1",
    id: sessionId,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    status: "sealed",
    controls,
    persona,
    candidateIds,
    candidateMap,
    cases: preparedCases,
    integrity: {
      caseSetSha256: sha256(normalizedCases.map((item) => ({ target: item.target, context: item.context, profile: item.profile }))),
      candidateConfigSha256: sha256(Object.values(candidateMap).map(({ baseUrl, requestedModel }) => ({ baseUrl, requestedModel }))),
      runPayloadSha256: sha256(stableStringify(preparedCases.map((item) => ({ messages: item.assembledMessages, promptSha256: item.promptSha256 })))),
    },
  };
  await store.save(session);
  return blindView(session);
}

export async function rateResponse({ sessionId, caseId, candidateId, score, comment, store }) {
  const parsedScore = Number(score);
  if (!VALID_SCORES.has(parsedScore)) throw new Error("Score must be one of 0, 2, 3, 4, or 5.");
  const session = await store.load(sessionId);
  if (session.status === "revealed") throw new Error("This session has already been revealed.");
  const caseItem = session.cases.find((item) => item.id === caseId);
  if (!caseItem) throw new Error("Case not found.");
  const response = caseItem.responses.find((item) => item.candidateId === candidateId);
  if (!response || response.status !== "success") throw new Error("Only successful responses can be rated.");
  caseItem.ratings[candidateId] = { score: parsedScore, comment: cleanText(comment).slice(0, 2000) || null };
  session.updatedAt = new Date().toISOString();
  await store.save(session);
  return { rating: caseItem.ratings[candidateId], progress: ratingProgress(session) };
}

export function summarize(session) {
  const rows = session.candidateIds.map((candidateId) => {
    const scores = [];
    let hardFailures = 0;
    let wins = 0;
    for (const caseItem of session.cases) {
      const score = caseItem.ratings[candidateId]?.score;
      if (VALID_SCORES.has(score)) {
        scores.push(score);
        if (score === 0) hardFailures += 1;
        const caseScores = Object.values(caseItem.ratings).map((rating) => rating.score);
        if (score > 0 && score === Math.max(...caseScores)) wins += 1;
      }
    }
    return {
      candidateId,
      ...session.candidateMap[candidateId],
      rated: scores.length,
      average: scores.length ? Number((scores.reduce((sum, value) => sum + value, 0) / scores.length).toFixed(3)) : null,
      hardFailures,
      wins,
    };
  });
  rows.sort((a, b) => a.hardFailures - b.hardFailures || (b.average ?? -1) - (a.average ?? -1) || b.wins - a.wins);
  return rows.map((row, index) => ({ rank: index + 1, ...row }));
}

export async function revealSession({ sessionId, store }) {
  const session = await store.load(sessionId);
  const progress = ratingProgress(session);
  if (!progress.readyToReveal) throw new Error(`Rate the remaining ${progress.required - progress.completed} response(s) before revealing.`);
  session.status = "revealed";
  session.revealedAt ||= new Date().toISOString();
  session.updatedAt = new Date().toISOString();
  session.summary = summarize(session);
  await store.save(session);
  const revealedCandidates = Object.fromEntries(Object.entries(session.candidateMap).map(([candidateId, candidate]) => {
    const providerReportedModels = [...new Set(session.cases.map((caseItem) =>
      caseItem.responses.find((response) => response.candidateId === candidateId)?.providerReportedModel
    ).filter(Boolean))];
    return [candidateId, { ...candidate, providerReportedModels }];
  }));
  return {
    id: session.id,
    status: session.status,
    revealedAt: session.revealedAt,
    candidateMap: revealedCandidates,
    summary: session.summary,
  };
}

export async function exportSession({ sessionId, store }) {
  const session = await store.load(sessionId);
  if (session.status !== "revealed") throw new Error("Reveal the session before exporting it.");
  return session;
}
