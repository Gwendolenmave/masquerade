import assert from "node:assert/strict";
import test from "node:test";

import { buildCodexScenePrompt, discoverCodexCandidates } from "../lib/codex-subscription.mjs";

test("Codex discovery prefers an explicit binary and retains a PATH fallback", () => {
  const candidates = discoverCodexCandidates({
    env: { MASQUERADE_CODEX_BIN: "/opt/codex-preview" },
    platform: "linux",
  });

  assert.deepEqual(candidates, [
    { command: "/opt/codex-preview", source: "MASQUERADE_CODEX_BIN", modified: Number.MAX_SAFE_INTEGER },
    { command: "codex", source: "PATH", modified: 0 },
  ]);
});

test("Codex scene prompt excludes system instructions and marks only the last user turn as target", () => {
  const prompt = buildCodexScenePrompt([
    { role: "system", content: "PRIVATE PERSONA INSTRUCTIONS" },
    { role: "user", content: "First user turn" },
    { role: "assistant", content: "Prior reply" },
    { role: "user", content: "Final user turn" },
  ]);

  assert.doesNotMatch(prompt, /PRIVATE PERSONA INSTRUCTIONS/);
  assert.match(prompt, /\[USER CONTEXT\]\nFirst user turn/);
  assert.match(prompt, /\[ASSISTANT CONTEXT\]\nPrior reply/);
  assert.match(prompt, /\[USER TARGET\]\nFinal user turn/);
  assert.equal((prompt.match(/\[USER TARGET\]/g) || []).length, 1);
});
