import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

test("public UI offers preset or imported materials and explicit AI egress consent", async () => {
  const [html, app, server] = await Promise.all([
    readFile(path.join(root, "public", "index.html"), "utf8"),
    readFile(path.join(root, "public", "app.js"), "utf8"),
    readFile(path.join(root, "server.mjs"), "utf8"),
  ]);

  assert.match(html, /name="persona-source" value="preset"/);
  assert.match(html, /name="persona-source" value="import"/);
  assert.match(html, /name="conversation-source" value="preset"/);
  assert.match(html, /name="conversation-source" value="import"/);
  assert.match(html, /id="participant-picker" hidden/);
  assert.match(html, /Which name is yours in this import\?/);
  assert.match(app, /\$\("#participant-picker"\)\.hidden = source !== "import"/);
  assert.match(html, /id="curator-consent"/);
  assert.match(html, /Public edition · local only/);
  assert.match(app, /\/api\/starter-kit/);
  assert.match(app, /\/api\/curate/);
  assert.match(html, /id="check-codex"/);
  assert.match(html, /id="login-codex"/);
  assert.match(html, /id="fill-codex-guests"/);
  assert.match(app, /\/api\/codex\/status/);
  assert.match(app, /\/api\/codex\/login/);
  assert.match(app, /codex-subscription:\/\/local/);
  assert.match(app, /apiKeyInput\.value = ""/);
  assert.doesNotMatch(`${html}\n${app}\n${server}`, /auth\.json/i);
  assert.doesNotMatch(html, /fake|scripted placeholder|demo guest/i);
  assert.doesNotMatch(server, /\/api\/demo/);
});
