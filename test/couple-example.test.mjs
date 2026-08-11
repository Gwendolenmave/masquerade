import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";

import { importConversation } from "../lib/importer.mjs";
import { compilePersona } from "../lib/prompt.mjs";
import { recommendCases } from "../lib/recommender.mjs";

const conversation = readFileSync(
  new URL("../examples/couple/conversation.txt", import.meta.url),
  "utf8",
);

test("safe couple example imports as a useful two-person transcript", () => {
  const imported = importConversation({
    filename: "conversation.txt",
    content: conversation,
  });

  assert.deepEqual(imported.participants, ["You", "Arti"]);
  assert.equal(imported.messageCount, 36);
});

const personaSources = [
  { name: "identity.md", role: "identity", sha256: "e42fc3bc0dd8c0964a3c3947d301c00838f6e51bdf7e6cf3f51863e7362ab817" },
  { name: "relationship.md", role: "relationship", sha256: "a9ff5ccfde75a9cfba075e16da94acd1b9672a46b2c3e473db1df9e9e492902f" },
  { name: "response-style.md", role: "response-style", sha256: "a60803a62f45d8ae8bbed530a93b75293b263c1c0e9d82a7e51fe41bce68f1ed" },
  { name: "intimacy.md", role: "intimacy", sha256: "1e50915dbba1b6397ab8e6fb3d702b02a276a0ac68ca83c34fe02002a22b381d" },
].map((file) => ({
  ...file,
  content: readFileSync(new URL(`../examples/couple/persona/${file.name}`, import.meta.url), "utf8"),
}));

test("couple example carries the exact public Delos Arti prompt snapshots", () => {
  for (const file of personaSources) {
    assert.equal(createHash("sha256").update(file.content).digest("hex"), file.sha256);
  }
});

test("Arti's optional Closeness block changes the intimacy prompt", () => {
  const core = compilePersona(personaSources, "core");
  const intimacy = compilePersona(personaSources, "core+intimacy");

  assert.notEqual(core.promptSha256, intimacy.promptSha256);
  assert.deepEqual(core.sections.map((section) => section.role), ["identity", "relationship", "response-style"]);
  assert.deepEqual(intimacy.sections.map((section) => section.role), ["identity", "relationship", "response-style", "intimacy"]);
});

test("safe couple example covers both public profiles", () => {
  const imported = importConversation({
    filename: "conversation.txt",
    content: conversation,
  });
  const recommended = recommendCases({
    messages: imported.messages,
    userName: "You",
  });
  const profiles = new Set(recommended.cases.map((item) => item.profile));

  assert.ok(profiles.has("core"));
  assert.ok(profiles.has("core+intimacy"));
  assert.deepEqual(recommended.packs.map((pack) => pack.id), ["core", "core+intimacy"]);
});

test("safe couple transcript contains no explicit material", () => {
  const excluded = /(?:nsfw|sex|情色|色情|做爱|高潮)/iu;
  assert.equal(excluded.test(conversation), false);
});
