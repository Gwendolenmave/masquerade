import { cleanText, makeId } from "./util.mjs";

function flattenTelegramText(value) {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return "";
  return value.map((part) => typeof part === "string" ? part : part?.text ?? "").join("");
}

function normalizeMessage(message, index) {
  const author = cleanText(message.author ?? message.from ?? message.sender ?? message.name ?? message.role);
  const text = cleanText(message.text ?? message.content ?? message.message ?? message.body);
  if (!author || !text) return null;
  return {
    id: cleanText(message.id) || `message-${index + 1}`,
    author,
    text,
    timestamp: cleanText(message.timestamp ?? message.date ?? message.created_at) || null,
  };
}

function parseTelegram(data) {
  return data.messages.map((message, index) => normalizeMessage({
    id: message.id,
    author: message.from ?? message.actor,
    text: flattenTelegramText(message.text ?? message.message),
    timestamp: message.date ?? message.date_unixtime,
  }, index)).filter(Boolean);
}

function parseArray(data) {
  return data.map(normalizeMessage).filter(Boolean);
}

function parseJsonLines(content) {
  const rows = [];
  for (const line of content.split(/\n+/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    rows.push(JSON.parse(trimmed));
  }
  return parseArray(rows);
}

function parsePlainText(content) {
  const messages = [];
  let current = null;
  for (const line of content.split(/\r?\n/)) {
    const match = line.match(/^\s*(?:\[([^\]]+)\]\s*)?([^:：]{1,80})[:：]\s*(.+)$/);
    if (match) {
      current = {
        id: `message-${messages.length + 1}`,
        timestamp: cleanText(match[1]) || null,
        author: cleanText(match[2]),
        text: cleanText(match[3]),
      };
      messages.push(current);
    } else if (current && line.trim()) {
      current.text += `\n${line.trim()}`;
    }
  }
  return messages;
}

export function importConversation({ content, filename = "conversation" }) {
  const raw = cleanText(content);
  if (!raw) throw new Error("Conversation file is empty.");

  let messages;
  let format = "plain-text";
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      messages = parseArray(parsed);
      format = "json-array";
    } else if (Array.isArray(parsed?.messages)) {
      const looksTelegram = parsed.messages.some((item) => "from" in item || Array.isArray(item.text));
      messages = looksTelegram ? parseTelegram(parsed) : parseArray(parsed.messages);
      format = looksTelegram ? "telegram-json" : "json-object";
    }
  } catch (error) {
    if (/\.jsonl$/i.test(filename)) {
      messages = parseJsonLines(raw);
      format = "jsonl";
    } else if (/\.json$/i.test(filename)) {
      throw new Error(`Invalid JSON: ${error.message}`);
    }
  }

  messages ??= parsePlainText(raw);
  if (messages.length < 2) {
    throw new Error("No usable conversation turns were found. Include an author and text for each turn.");
  }

  const participants = [...new Set(messages.map((message) => message.author))];
  if (participants.length < 2) {
    throw new Error("At least two participants are required for a blind comparison.");
  }

  return {
    importId: makeId("import"),
    filename: cleanText(filename),
    format,
    participants,
    messageCount: messages.length,
    messages,
  };
}
