import assert from "node:assert/strict";
import test from "node:test";

import { recommendCases } from "../lib/recommender.mjs";

test("assistant wording cannot activate an intimacy profile by itself", () => {
  const result = recommendCases({
    userName: "Mira",
    messages: [
      { id: "1", author: "Mira", text: "今天把接口修完了" },
      { id: "2", author: "Rowan", text: "宝贝亲亲抱抱，过来靠近我" },
      { id: "3", author: "Mira", text: "下一步跑测试" },
      { id: "4", author: "Rowan", text: "好" },
    ],
  });
  assert.equal(result.cases[1].profile, "core");
});

test("strong user signal selects the intimacy section and preserves context order", () => {
  const result = recommendCases({
    userName: "Mira",
    messages: [
      { id: "1", author: "Mira", text: "先做完工作" },
      { id: "2", author: "Rowan", text: "好" },
      { id: "3", author: "Mira", text: "想你，抱抱我" },
      { id: "4", author: "Rowan", text: "过来" },
    ],
  });
  const caseItem = result.cases[1];
  assert.equal(caseItem.profile, "core+intimacy");
  assert.deepEqual(caseItem.context.map((item) => item.text), ["先做完工作", "好"]);
});

test("recommendations are bounded and expose the two public prompt profiles", () => {
  const messages = [];
  for (let i = 0; i < 30; i += 1) {
    messages.push({ id: `u${i}`, author: "Mira", text: `请处理第 ${i} 个代码问题` });
    messages.push({ id: `a${i}`, author: "Rowan", text: `第 ${i} 个回复` });
  }
  const result = recommendCases({ messages, userName: "Mira" });
  assert.deepEqual(result.packs.map((pack) => pack.id), [
    "core",
    "core+intimacy",
  ]);
  assert.ok(result.packs.every((pack) => pack.caseIds.length <= 8));
  assert.equal(result.cases.at(-1).context.length, 10);
});
