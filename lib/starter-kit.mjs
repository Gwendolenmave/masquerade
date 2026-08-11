import { readFile } from "node:fs/promises";
import path from "node:path";

import { importConversation } from "./importer.mjs";
import { recommendCases } from "./recommender.mjs";

const PERSONA_FILES = [
  ["identity.md", "identity"],
  ["relationship.md", "relationship"],
  ["response-style.md", "response-style"],
  ["intimacy.md", "intimacy"],
];

export async function loadStarterKit({ rootDirectory }) {
  const exampleDirectory = path.join(rootDirectory, "examples", "couple");
  const personaFiles = await Promise.all(PERSONA_FILES.map(async ([name, role]) => ({
    name,
    role,
    content: await readFile(path.join(exampleDirectory, "persona", name), "utf8"),
  })));
  const imported = importConversation({
    filename: "arti-example-conversation.txt",
    content: await readFile(path.join(exampleDirectory, "conversation.txt"), "utf8"),
  });
  const userName = "You";

  return {
    schemaVersion: "masquerade-starter-kit/v1",
    persona: {
      id: "artemis",
      displayName: "Artemis (Arti)",
      description: "The public default persona from Delos, including its optional Closeness block.",
      files: personaFiles,
    },
    conversation: {
      id: "arti-couple-example",
      displayName: "You and Arti — everyday couple chat",
      description: "A fictional everyday conversation with ordinary care, teasing, correction, planning, and affection.",
      userName,
      imported,
      recommendations: recommendCases({ messages: imported.messages, userName }),
    },
  };
}
