import assert from "node:assert/strict";
import test from "node:test";

import { callProvider } from "../lib/provider.mjs";

test("provider errors redact an echoed credential", async () => {
  const result = await callProvider({
    provider: { baseUrl: "https://example.test/v1", model: "demo", apiKey: "TOP_SECRET_VALUE" },
    messages: [{ role: "user", content: "hello" }],
    temperature: 0.7,
    maxTokens: 100,
    timeoutMs: 1000,
    fetchImpl: async () => new Response(JSON.stringify({ error: { message: "bad key TOP_SECRET_VALUE" } }), { status: 401 }),
  });
  assert.equal(result.status, "error");
  assert.doesNotMatch(result.error, /TOP_SECRET_VALUE/);
  assert.match(result.error, /\[redacted\]/);
});

test("Codex subscription candidates use the local adapter without an API request", async () => {
  let fetchCalled = false;
  let received;
  const result = await callProvider({
    provider: {
      kind: "codex-subscription",
      baseUrl: "codex-subscription://local",
      model: "gpt-test",
      apiKey: "",
    },
    messages: [
      { role: "system", content: "You are Artemis." },
      { role: "user", content: "Dinner?" },
    ],
    reasoningEffort: "low",
    temperature: 0.7,
    maxTokens: 100,
    timeoutMs: 1000,
    codexSubscription: {
      async complete(input) {
        received = input;
        return {
          text: "Noodles.",
          servedModel: "gpt-test",
          receiptVerified: true,
          usage: { inputTokens: 12, outputTokens: 3 },
        };
      },
    },
    fetchImpl: async () => {
      fetchCalled = true;
      throw new Error("API transport must not be used");
    },
  });

  assert.equal(fetchCalled, false);
  assert.deepEqual(received, {
    model: "gpt-test",
    messages: [
      { role: "system", content: "You are Artemis." },
      { role: "user", content: "Dinner?" },
    ],
    reasoningEffort: "low",
    timeoutMs: 1000,
  });
  assert.equal(result.status, "success");
  assert.equal(result.text, "Noodles.");
  assert.equal(result.providerReportedModel, "gpt-test");
  assert.equal(result.modelEvidence, "codex-thread-receipt");
  assert.equal(result.servedModelVerified, true);
});
