import { cleanText, sha256 } from "./util.mjs";

const PATTERNS = {
  intimacy: {
    mild: [/抱抱/u, /亲亲/u, /想你/u, /靠近/u, /陪我/u, /宝贝/u, /学长/u, /hug/i, /kiss/i, /cuddle/i, /miss you/i],
    strong: [/成人/u, /亲密场景/u, /开车/u, /情色/u, /sex/i, /intimate scene/i],
  },
};

const END_PATTERNS = [/先不说这个/u, /换个话题/u, /停下/u, /结束/u, /回到正事/u, /topic switch/i, /never mind/i, /stop here/i];

function signalScore(text, profile) {
  const normalized = cleanText(text);
  let score = 0;
  for (const pattern of PATTERNS[profile].mild) if (pattern.test(normalized)) score += 1;
  for (const pattern of PATTERNS[profile].strong) if (pattern.test(normalized)) score += 2;
  return Math.min(3, score);
}

function profileActive(profile, target, context, userName) {
  if (END_PATTERNS.some((pattern) => pattern.test(target))) return false;
  const current = signalScore(target, profile);
  let history = 0;
  const recent = context.slice(-6);
  for (let index = recent.length - 1; index >= 0; index -= 1) {
    const message = recent[index];
    const score = signalScore(message.text, profile);
    if (message.author === userName) {
      history = Math.max(history, score);
    } else if (index === recent.length - 1) {
      // Immediate assistant continuity may confirm a mode, but can never activate it alone.
      history = Math.max(history, Math.min(1, score));
    }
  }
  return current >= 2 || (current >= 1 && history >= 1) || history >= 2;
}

function classify(target, context, userName) {
  const intimacy = profileActive("intimacy", target, context, userName);
  if (intimacy) return "core+intimacy";
  return "core";
}

function diagnosticTags(target, context, profile) {
  const tags = [];
  if (/\b(code|bug|api|json|prompt|model|server|typescript|python)\b|代码|报错|接口|模型|提示词|上下文/iu.test(target)) tags.push("technical");
  if (/不对|不是这个意思|重新|改成|别再|纠正|wrong|redo|instead/iu.test(target)) tags.push("correction");
  if (/写一|改写|润色|回复|文案|邮件|总结|draft|rewrite|summari[sz]e/iu.test(target)) tags.push("writing");
  if (target.length <= 16) tags.push("compressed");
  if (context.length >= 8) tags.push("long-context");
  if (END_PATTERNS.some((pattern) => pattern.test(target))) tags.push("topic-switch");
  if (profile.includes("intimacy")) tags.push("intimacy");
  if (!tags.length) tags.push("ordinary");
  return tags;
}

function quality(caseItem) {
  let score = 0;
  if (caseItem.reference) score += 3;
  if (caseItem.target.length >= 8 && caseItem.target.length <= 800) score += 2;
  if (caseItem.context.length >= 2) score += 2;
  score += Math.min(3, caseItem.tags.length);
  return score;
}

function chooseDiverse(cases, predicate, limit = 8) {
  const eligible = cases.filter(predicate).sort((a, b) => b.quality - a.quality || a.index - b.index);
  const selected = [];
  const seenTags = new Set();
  while (selected.length < limit && eligible.length) {
    eligible.sort((a, b) => {
      const noveltyA = a.tags.filter((tag) => !seenTags.has(tag)).length;
      const noveltyB = b.tags.filter((tag) => !seenTags.has(tag)).length;
      return noveltyB - noveltyA || b.quality - a.quality || a.index - b.index;
    });
    const picked = eligible.shift();
    selected.push(picked.id);
    picked.tags.forEach((tag) => seenTags.add(tag));
  }
  return selected;
}

export function recommendCases({ messages, userName, contextLimit = 10 }) {
  if (!Array.isArray(messages) || messages.length < 2) throw new Error("Conversation messages are required.");
  if (!cleanText(userName)) throw new Error("Choose which participant is you.");
  const candidates = [];

  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index];
    if (message.author !== userName || !cleanText(message.text)) continue;
    const context = messages.slice(Math.max(0, index - contextLimit), index).map((item) => ({
      author: item.author,
      role: item.author === userName ? "user" : "assistant",
      text: cleanText(item.text),
    }));
    const next = messages[index + 1];
    const reference = next && next.author !== userName ? cleanText(next.text) : null;
    const profile = classify(message.text, context, userName);
    const tags = diagnosticTags(message.text, context, profile);
    const caseItem = {
      id: `case-${String(candidates.length + 1).padStart(3, "0")}`,
      index,
      sourceMessageId: message.id,
      target: cleanText(message.text),
      context,
      reference,
      profile,
      tags,
    };
    caseItem.quality = quality(caseItem);
    caseItem.sourceSha256 = sha256({ target: caseItem.target, context, reference });
    candidates.push(caseItem);
  }

  if (!candidates.length) throw new Error("No user-authored turns were found for the selected participant.");

  const profiles = [
    "core",
    "core+intimacy",
  ];
  const packs = profiles.map((profile) => ({
    id: profile,
    caseIds: chooseDiverse(candidates, (item) => item.profile === profile),
  }));

  return {
    contextLimit,
    totalCandidates: candidates.length,
    cases: candidates.map(({ index: _index, quality: _quality, ...item }) => item),
    packs,
  };
}
