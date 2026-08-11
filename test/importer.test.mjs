import assert from "node:assert/strict";
import test from "node:test";

import { importConversation } from "../lib/importer.mjs";

test("imports Telegram JSON and flattens rich text without losing participants", () => {
  const result = importConversation({
    filename: "result.json",
    content: JSON.stringify({ messages: [
      { id: 1, from: "Mira", date: "2026-08-01", text: ["Rowan", { type: "bold", text: "在吗" }] },
      { id: 2, from: "Rowan", date: "2026-08-01", text: "在，给我看看。" },
    ] }),
  });
  assert.equal(result.format, "telegram-json");
  assert.deepEqual(result.participants, ["Mira", "Rowan"]);
  assert.equal(result.messages[0].text, "Rowan在吗");
});

test("imports plain Name: message transcripts and continuation lines", () => {
  const result = importConversation({
    filename: "chat.txt",
    content: "Mira: 第一行\n继续说\nRowan: 收到",
  });
  assert.equal(result.messages[0].text, "第一行\n继续说");
  assert.equal(result.messages[1].author, "Rowan");
});

test("rejects a one-participant transcript", () => {
  assert.throws(() => importConversation({ content: "Mira: one\nMira: two" }), /two participants/i);
});
