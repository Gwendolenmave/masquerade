import assert from "node:assert/strict";
import test from "node:test";

import { assembleCase, compilePersona, inferPersonaRole } from "../lib/prompt.mjs";

const files = [
  { name: "response-style.md", role: "response-style", content: "STYLE" },
  { name: "identity.md", role: "identity", content: "IDENTITY" },
  { name: "memory-policy.md", role: "memory-policy", content: "MEMORY MUST NOT ENTER CHAT" },
  { name: "intimacy.md", role: "intimacy", content: "INTIMACY" },
  { name: "relationship.md", role: "relationship", content: "RELATIONSHIP" },
];

test("persona sections compile in a fixed order with conditional modules", () => {
  const compiled = compilePersona(files, "core+intimacy");
  assert.deepEqual(compiled.sections.map((item) => item.role), ["identity", "relationship", "response-style", "intimacy"]);
  assert.ok(compiled.systemPrompt.indexOf("IDENTITY") < compiled.systemPrompt.indexOf("RELATIONSHIP"));
  assert.match(compiled.systemPrompt, /INTIMACY/);
  assert.doesNotMatch(compiled.systemPrompt, /MEMORY MUST NOT ENTER CHAT/);
});

test("case assembly puts frozen context before the current user message", () => {
  const result = assembleCase({
    personaFiles: files,
    caseItem: {
      profile: "core",
      context: [{ role: "user", text: "one" }, { role: "assistant", text: "two" }],
      target: "three",
    },
  });
  assert.deepEqual(result.messages.map((item) => item.role), ["system", "user", "assistant", "user"]);
  assert.deepEqual(result.messages.slice(1).map((item) => item.content), ["one", "two", "three"]);
  assert.equal(result.messagesSha256.length, 64);
});

test("UI microcopy is absent from an assembled prompt", () => {
  const result = compilePersona(files, "core");
  assert.doesNotMatch(result.systemPrompt, /Begin the Masquerade|Unmask the Ballroom/);
  assert.equal(inferPersonaRole("MY-RESPONSE-STYLE.md"), "response-style");
});
