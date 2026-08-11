import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { blindView, exportSession, rateResponse, revealSession, runBenchmark } from "./lib/benchmark.mjs";
import { curateCases } from "./lib/curator.mjs";
import { importConversation } from "./lib/importer.mjs";
import { recommendCases } from "./lib/recommender.mjs";
import { SessionStore } from "./lib/session-store.mjs";
import { loadStarterKit } from "./lib/starter-kit.mjs";
import { CodexSubscriptionManager } from "./lib/codex-subscription.mjs";
import { clampInteger, publicError } from "./lib/util.mjs";

const root = path.dirname(fileURLToPath(import.meta.url));
const publicDirectory = path.join(root, "public");
const store = new SessionStore(path.join(root, "data", "sessions"));
await store.initialize();
const starterKit = await loadStarterKit({ rootDirectory: root });
const codexSubscription = new CodexSubscriptionManager();

const HOST = "127.0.0.1";
const PORT = clampInteger(process.env.MASQUERADE_PORT, 4173, 1024, 65535);
const BODY_LIMIT = 30 * 1024 * 1024;
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
};

function json(response, status, value, headers = {}) {
  const body = JSON.stringify(value);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store",
    ...headers,
  });
  response.end(body);
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > BODY_LIMIT) throw new Error("Request body is too large.");
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { throw new Error("Request body must be valid JSON."); }
}

async function api(request, response, url) {
  if (request.method === "GET" && url.pathname === "/api/health") {
    return json(response, 200, { ok: true, service: "masquerade", loopbackOnly: true });
  }
  if (request.method === "GET" && url.pathname === "/api/starter-kit") {
    return json(response, 200, starterKit);
  }
  if (request.method === "GET" && url.pathname === "/api/codex/status") {
    return json(response, 200, await codexSubscription.status());
  }
  if (request.method === "POST" && url.pathname === "/api/codex/login") {
    return json(response, 200, await codexSubscription.startLogin());
  }
  if (request.method === "POST" && url.pathname === "/api/import") {
    return json(response, 200, importConversation(await readJson(request)));
  }
  if (request.method === "POST" && url.pathname === "/api/recommend") {
    return json(response, 200, recommendCases(await readJson(request)));
  }
  if (request.method === "POST" && url.pathname === "/api/curate") {
    return json(response, 200, await curateCases(await readJson(request)));
  }
  if (request.method === "POST" && url.pathname === "/api/run") {
    return json(response, 200, await runBenchmark({ ...(await readJson(request)), store, codexSubscription }));
  }

  const ratingMatch = url.pathname.match(/^\/api\/sessions\/(session_[A-Za-z0-9_-]+)\/ratings$/);
  if (request.method === "POST" && ratingMatch) {
    return json(response, 200, await rateResponse({ ...(await readJson(request)), sessionId: ratingMatch[1], store }));
  }
  const revealMatch = url.pathname.match(/^\/api\/sessions\/(session_[A-Za-z0-9_-]+)\/reveal$/);
  if (request.method === "POST" && revealMatch) {
    return json(response, 200, await revealSession({ sessionId: revealMatch[1], store }));
  }
  const exportMatch = url.pathname.match(/^\/api\/sessions\/(session_[A-Za-z0-9_-]+)\/export$/);
  if (request.method === "GET" && exportMatch) {
    const session = await exportSession({ sessionId: exportMatch[1], store });
    return json(response, 200, session, {
      "content-disposition": `attachment; filename="${session.id}.json"`,
    });
  }
  const sessionMatch = url.pathname.match(/^\/api\/sessions\/(session_[A-Za-z0-9_-]+)$/);
  if (request.method === "GET" && sessionMatch) {
    const session = await store.load(sessionMatch[1]);
    return json(response, 200, session.status === "revealed" ? {
      ...blindView(session),
      candidateMap: session.candidateMap,
      summary: session.summary,
    } : blindView(session));
  }
  return false;
}

async function staticFile(response, url) {
  const requestPath = url.pathname === "/" ? "/index.html" : url.pathname;
  const decoded = decodeURIComponent(requestPath);
  const target = path.resolve(publicDirectory, `.${decoded}`);
  if (!target.startsWith(`${publicDirectory}${path.sep}`)) return false;
  try {
    const info = await stat(target);
    if (!info.isFile()) return false;
    response.writeHead(200, {
      "content-type": MIME[path.extname(target)] || "application/octet-stream",
      "content-length": info.size,
      "cache-control": path.extname(target) === ".html" ? "no-store" : "public, max-age=300",
    });
    createReadStream(target).pipe(response);
    return true;
  } catch {
    return false;
  }
}

const server = createServer(async (request, response) => {
  response.setHeader("x-content-type-options", "nosniff");
  response.setHeader("referrer-policy", "no-referrer");
  response.setHeader("content-security-policy", "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; base-uri 'none'; frame-ancestors 'none'");
  try {
    const url = new URL(request.url, `http://${request.headers.host || `${HOST}:${PORT}`}`);
    if (url.pathname.startsWith("/api/")) {
      const handled = await api(request, response, url);
      if (handled !== false) return;
      return json(response, 404, { error: "Not found." });
    }
    if (request.method === "GET" && await staticFile(response, url)) return;
    json(response, 404, { error: "Not found." });
  } catch (error) {
    json(response, /not found/i.test(error.message) ? 404 : 400, { error: publicError(error) });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Masquerade is ready at http://${HOST}:${PORT}`);
  console.log("Local loopback only. Secrets are kept in request memory and are never written to session files.");
});

async function shutdown() {
  await codexSubscription.close().catch(() => undefined);
  server.close(() => process.exit(0));
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
