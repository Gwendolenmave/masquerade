import assert from "node:assert/strict";
import test from "node:test";

import { curateCases } from "../lib/curator.mjs";

const messages = [
  { id: "1", author: "Mira", text: "今天把清单排一下" },
  { id: "2", author: "Arti", text: "先排会阻塞别人的那项。" },
  { id: "3", author: "Mira", text: "帮我改写这句消息" },
  { id: "4", author: "Arti", text: "发来。" },
  { id: "5", author: "Mira", text: "想你，抱抱我" },
  { id: "6", author: "Arti", text: "明天见面补上。" },
];

test("AI curator can refine local candidates without persisting its credential", async () => {
  let request;
  const result = await curateCases({
    messages,
    userName: "Mira",
    provider: { baseUrl: "https://curator.test/v1", model: "curator-model", apiKey: "CURATOR_SECRET" },
    fetchImpl: async (url, options) => {
      request = { url: String(url), body: JSON.parse(options.body), authorization: options.headers.authorization };
      return new Response(JSON.stringify({
        model: "reported-curator",
        choices: [{ message: { content: JSON.stringify({
          profiles: {
            core: ["case-002"],
            "core+intimacy": ["case-003"],
          },
        }) } }],
      }), { status: 200 });
    },
  });

  assert.equal(request.authorization, "Bearer CURATOR_SECRET");
  assert.equal(request.body.temperature, 0);
  assert.equal(result.packs.find((pack) => pack.id === "core").caseIds[0], "case-002");
  assert.equal(result.curation.transcriptScope, "locally-prepared-candidate-slate");
  assert.doesNotMatch(JSON.stringify(result), /CURATOR_SECRET/);
});

test("AI curator rejects invented or cross-profile case ids", async () => {
  await assert.rejects(() => curateCases({
    messages,
    userName: "Mira",
    provider: { baseUrl: "https://curator.test/v1", model: "curator-model", apiKey: "" },
    fetchImpl: async () => new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({
        profiles: {
          core: ["case-003"],
          "core+intimacy": [],
        },
      }) } }],
    }), { status: 200 }),
  }), /outside the supplied core candidates/i);
});
