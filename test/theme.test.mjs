import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

test("light and dark themes are switchable without entering model semantics", async () => {
  const [html, css, theme, copy, prompt] = await Promise.all([
    readFile(path.join(root, "public", "index.html"), "utf8"),
    readFile(path.join(root, "public", "theme.css"), "utf8"),
    readFile(path.join(root, "public", "theme.js"), "utf8"),
    readFile(path.join(root, "public", "ui-copy.js"), "utf8"),
    readFile(path.join(root, "lib", "prompt.mjs"), "utf8"),
  ]);
  assert.match(html, /id="theme-toggle"/);
  assert.match(html, /data-default-theme="light"/);
  assert.match(css, /html\[data-theme="dark"\]/);
  assert.match(theme, /masquerade-color-theme/);
  assert.match(copy, /Enter the night|Return to daylight/);
  assert.doesNotMatch(prompt, /Enter the night|Return to daylight|masquerade-color-theme/);
});
