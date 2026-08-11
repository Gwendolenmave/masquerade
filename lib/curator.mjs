import { callProvider } from "./provider.mjs";
import { recommendCases } from "./recommender.mjs";
import { clampInteger, cleanText } from "./util.mjs";

const PROFILE_IDS = [
  "core",
  "core+intimacy",
];

function truncate(value, limit) {
  const text = cleanText(value);
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

function evenlySample(items, limit) {
  if (items.length <= limit) return [...items];
  if (limit === 1) return [items.at(-1)];
  return Array.from({ length: limit }, (_, index) => items[Math.round(index * (items.length - 1) / (limit - 1))]);
}

function buildCandidateSlate(recommendations, perProfile = 12) {
  const caseById = new Map(recommendations.cases.map((caseItem) => [caseItem.id, caseItem]));
  const slate = [];
  for (const profile of PROFILE_IDS) {
    const localPack = recommendations.packs.find((pack) => pack.id === profile)?.caseIds || [];
    const priority = localPack.map((id) => caseById.get(id)).filter(Boolean);
    const priorityIds = new Set(priority.map((caseItem) => caseItem.id));
    const remaining = recommendations.cases.filter((caseItem) => caseItem.profile === profile && !priorityIds.has(caseItem.id));
    const selected = [...priority, ...evenlySample(remaining, Math.max(0, perProfile - priority.length))].slice(0, perProfile);
    for (const caseItem of selected) {
      slate.push({
        caseId: caseItem.id,
        profile: caseItem.profile,
        tags: caseItem.tags,
        target: truncate(caseItem.target, 400),
        recentContext: caseItem.context.slice(-2).map((message) => ({
          role: message.role,
          text: truncate(message.text, 240),
        })),
        reference: truncate(caseItem.reference, 400) || null,
      });
    }
  }
  return slate;
}

function parseJsonObject(text) {
  const normalized = cleanText(text).replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
  const start = normalized.indexOf("{");
  const end = normalized.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("AI curator did not return a JSON object.");
  try {
    return JSON.parse(normalized.slice(start, end + 1));
  } catch (error) {
    throw new Error(`AI curator returned invalid JSON: ${error.message}`);
  }
}

function validateSelections(parsed, slate) {
  const available = new Map(slate.map((caseItem) => [caseItem.caseId, caseItem]));
  const packs = [];
  let selectedCount = 0;
  for (const profile of PROFILE_IDS) {
    const requested = parsed?.profiles?.[profile];
    const ids = Array.isArray(requested) ? [...new Set(requested.map(cleanText).filter(Boolean))].slice(0, 8) : [];
    for (const id of ids) {
      const candidate = available.get(id);
      if (!candidate || candidate.profile !== profile) {
        throw new Error(`AI curator selected ${id} outside the supplied ${profile} candidates.`);
      }
    }
    selectedCount += ids.length;
    packs.push({ id: profile, caseIds: ids });
  }
  if (!selectedCount) throw new Error("AI curator did not select any usable scenes.");
  return { packs, selectedCount };
}

export async function curateCases({ messages, userName, provider, settings = {}, fetchImpl = fetch }) {
  const recommendations = recommendCases({ messages, userName });
  const slate = buildCandidateSlate(recommendations);
  if (!slate.length) throw new Error("No local candidate scenes are available for AI curation.");

  const systemPrompt = [
    "You select diagnostic conversation scenes for a blind persona-model comparison.",
    "Return JSON only, with this exact shape:",
    '{"profiles":{"core":["case-001"],"core+intimacy":[]}}',
    "Use only supplied caseId values and keep each case in its supplied profile.",
    "Select at most eight scenes per profile. Prefer diverse, natural turns that expose response quality, continuity, correction handling, concise messages, writing help, topic changes, or longer context.",
    "Do not rewrite messages, change a case's supplied profile, or fill a profile that has no good candidate.",
  ].join("\n");
  const result = await callProvider({
    provider,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: JSON.stringify({ userName: cleanText(userName), candidates: slate }) },
    ],
    temperature: 0,
    maxTokens: 1200,
    timeoutMs: clampInteger(settings.timeoutMs, 60000, 1000, 180000),
    fetchImpl,
  });
  if (result.status !== "success") throw new Error(`AI curation failed: ${result.error}`);

  const { packs, selectedCount } = validateSelections(parseJsonObject(result.text), slate);
  return {
    ...recommendations,
    packs,
    curation: {
      method: "ai",
      candidateCountPresented: slate.length,
      selectedCount,
      requestedModel: result.requestedModel,
      providerReportedModel: result.providerReportedModel,
      servedModelVerified: false,
      transcriptScope: "locally-prepared-candidate-slate",
    },
  };
}
