import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { blindView, rateResponse, revealSession, runBenchmark } from "../lib/benchmark.mjs";
import { SessionStore } from "../lib/session-store.mjs";

test("blind run freezes payloads, hides identities, and never persists API keys", async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "masquerade-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = new SessionStore(directory);
  const requestBodies = [];
  const fetchImpl = async (url, options) => {
    requestBodies.push({ url: String(url), body: JSON.parse(options.body), authorization: options.headers.authorization });
    const model = String(url).includes("one.test") ? "reported-one" : "reported-two";
    return new Response(JSON.stringify({
      model,
      choices: [{ message: { content: `answer from ${model}` }, finish_reason: "stop" }],
      usage: { prompt_tokens: 10, completion_tokens: 4 },
    }), { status: 200, headers: { "content-type": "application/json" } });
  };

  const blind = await runBenchmark({
    store,
    fetchImpl,
    personaFiles: [{ name: "identity.md", role: "identity", content: "A local test persona." }],
    cases: [{ id: "case-001", target: "hello", context: [{ role: "assistant", text: "prior" }], profile: "core", tags: ["ordinary"] }],
    providers: [
      { label: "One", baseUrl: "https://one.test/v1", model: "model-one", apiKey: "SECRET_ONE" },
      { label: "Two", baseUrl: "https://two.test/v1", model: "model-two", apiKey: "SECRET_TWO" },
    ],
  });

  assert.equal(requestBodies.length, 2);
  assert.deepEqual(requestBodies[0].body.messages, requestBodies[1].body.messages);
  assert.deepEqual(blind.candidateIds, ["candidate-01", "candidate-02"]);
  assert.ok(blind.cases[0].responses.every((response) =>
    !("requestedModel" in response)
    && !("providerReportedModel" in response)
    && !("modelEvidence" in response)
    && !("servedModelVerified" in response)
    && !("latencyMs" in response)
    && !("finishReason" in response)
    && !("usage" in response)
  ));
  assert.equal("candidateMap" in blind, false);

  const persistedText = await readFile(path.join(directory, `${blind.id}.json`), "utf8");
  assert.doesNotMatch(persistedText, /SECRET_ONE|SECRET_TWO/);
  const persisted = JSON.parse(persistedText);
  assert.equal(persisted.cases[0].assembledMessages.at(-1).content, "hello");
  assert.equal(persisted.cases[0].messagesSha256.length, 64);

  for (const candidateId of blind.candidateIds) {
    await rateResponse({ sessionId: blind.id, caseId: "case-001", candidateId, score: candidateId.endsWith("01") ? 5 : 3, comment: "local note", store });
  }
  const revealed = await revealSession({ sessionId: blind.id, store });
  assert.equal(revealed.status, "revealed");
  assert.equal(revealed.summary[0].average, 5);
  assert.ok(Object.values(revealed.candidateMap).every((candidate) => candidate.providerReportedModels.length === 1));
});

test("blind view replaces provider-specific failure details with one sealed message", () => {
  const view = blindView({
    schemaVersion: "masquerade-session/v1",
    id: "session_12345678",
    createdAt: "2026-01-01T00:00:00.000Z",
    status: "sealed",
    controls: {},
    persona: [],
    candidateIds: ["candidate-01"],
    cases: [{
      id: "case-001",
      target: "hello",
      context: [],
      profile: "core",
      tags: [],
      promptSha256: "a".repeat(64),
      messagesSha256: "b".repeat(64),
      contextTurnCount: 0,
      ratings: {},
      responses: [{
        candidateId: "candidate-01",
        status: "error",
        text: "",
        error: "Provider-specific failure from model-x at https://provider.example/v1",
        latencyMs: 1200,
        modelEvidence: "response-model-field",
      }],
    }],
  });

  assert.deepEqual(view.cases[0].responses[0], {
    candidateId: "candidate-01",
    status: "error",
    text: "",
    error: "Candidate call failed.",
  });
});
