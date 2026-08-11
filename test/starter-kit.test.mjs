import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { loadStarterKit } from "../lib/starter-kit.mjs";

test("starter kit is immediately usable with Arti and the public example", async () => {
  const rootDirectory = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const kit = await loadStarterKit({ rootDirectory });

  assert.equal(kit.persona.id, "artemis");
  assert.deepEqual(kit.persona.files.map((file) => file.role), ["identity", "relationship", "response-style", "intimacy"]);
  assert.deepEqual(kit.conversation.imported.participants, ["You", "Arti"]);
  assert.equal(kit.conversation.userName, "You");
  assert.ok(kit.conversation.recommendations.packs.find((pack) => pack.id === "core").caseIds.length > 0);
  assert.ok(kit.conversation.recommendations.packs.find((pack) => pack.id === "core+intimacy").caseIds.length > 0);
});
