import { cleanText, sha256, stableStringify } from "./util.mjs";

const CORE_ORDER = ["identity", "relationship", "response-style", "core"];
const OPTIONAL_BY_PROFILE = {
  "core": [],
  "core+intimacy": ["intimacy"],
};

export function inferPersonaRole(filename) {
  const name = String(filename || "").toLowerCase();
  if (name.includes("identity")) return "identity";
  if (name.includes("relationship")) return "relationship";
  if (name.includes("response-style") || name.includes("style")) return "response-style";
  if (name.includes("intimacy")) return "intimacy";
  if (name.includes("memory")) return "memory-policy";
  return "core";
}

export function compilePersona(personaFiles, profile = "core") {
  if (!Array.isArray(personaFiles) || !personaFiles.length) throw new Error("At least one persona file is required.");
  if (!(profile in OPTIONAL_BY_PROFILE)) throw new Error(`Unknown prompt profile: ${profile}`);

  const normalized = personaFiles.map((file, index) => ({
    name: cleanText(file.name) || `persona-${index + 1}.md`,
    role: cleanText(file.role) || inferPersonaRole(file.name),
    content: cleanText(file.content),
  })).filter((file) => file.content && file.role !== "memory-policy");

  const allowedRoles = new Set([...CORE_ORDER, ...OPTIONAL_BY_PROFILE[profile]]);
  const selected = normalized.filter((file) => allowedRoles.has(file.role));
  selected.sort((a, b) => {
    const roleA = CORE_ORDER.indexOf(a.role) >= 0 ? CORE_ORDER.indexOf(a.role) : CORE_ORDER.length + OPTIONAL_BY_PROFILE[profile].indexOf(a.role);
    const roleB = CORE_ORDER.indexOf(b.role) >= 0 ? CORE_ORDER.indexOf(b.role) : CORE_ORDER.length + OPTIONAL_BY_PROFILE[profile].indexOf(b.role);
    return roleA - roleB || a.name.localeCompare(b.name);
  });
  if (!selected.length) throw new Error(`No persona sections apply to profile ${profile}.`);

  const sectionHashes = selected.map((file) => ({ name: file.name, role: file.role, sha256: sha256(file.content) }));
  const systemPrompt = selected.map((file) => [
    `<persona-section role="${file.role}" name="${file.name}">`,
    file.content,
    "</persona-section>",
  ].join("\n")).join("\n\n");

  return {
    profile,
    systemPrompt,
    promptSha256: sha256(systemPrompt),
    sections: sectionHashes,
  };
}

export function assembleCase({ caseItem, personaFiles, contextLimit = 10 }) {
  const compiled = compilePersona(personaFiles, caseItem.profile);
  const context = (caseItem.context || []).slice(-contextLimit).map((message) => ({
    role: message.role === "user" ? "user" : "assistant",
    content: cleanText(message.text ?? message.content),
  })).filter((message) => message.content);
  const messages = [
    { role: "system", content: compiled.systemPrompt },
    ...context,
    { role: "user", content: cleanText(caseItem.target) },
  ];
  return {
    ...compiled,
    messages,
    messagesSha256: sha256(stableStringify(messages)),
    contextTurnCount: context.length,
  };
}
