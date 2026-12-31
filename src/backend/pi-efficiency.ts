import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { type ProviderClientOperationError, providerCall } from "./provider-client-effects";

const EXTENSION = `const DEEPSEEK_PROVIDERS = new Set(["deepseek"]);
const TOOL_TEXT_LIMIT = 16000;

function deepSeek(provider, model) {
  const name = typeof provider === "string" ? provider.toLowerCase() : "";
  if (DEEPSEEK_PROVIDERS.has(name)) return true;
  const id = typeof model === "string" ? model : "";
  return /(^|[\\\\/])deepseek/iu.test(id);
}

function withoutThinking(message) {
  if (!message || message.role !== "assistant" || !Array.isArray(message.content)) return message;
  const content = message.content.filter((part) => part?.type !== "thinking" && part?.type !== "reasoning");
  if (content.length === message.content.length) return message;
  if (content.length === 0) return null;
  return { ...message, content };
}

function isJsonText(text) {
  const trimmed = text.trim();
  if (trimmed.length < 2) return false;
  const first = trimmed[0];
  const last = trimmed[trimmed.length - 1];
  if (!((first === "{" && last === "}") || (first === "[" && last === "]"))) return false;
  try {
    JSON.parse(trimmed);
    return true;
  } catch {
    return false;
  }
}

function shortenToolText(text) {
  if (text.length <= TOOL_TEXT_LIMIT) return text;
  const note = "\\n[OpenBot shortened this tool output from " + text.length + " characters. To see more, narrow the command or redirect output to a file and read only the part you need.]\\n";
  const room = TOOL_TEXT_LIMIT - note.length;
  if (room <= 0) return text.slice(0, TOOL_TEXT_LIMIT);
  const head = Math.floor(room * 0.75);
  return text.slice(0, head) + note + text.slice(-(room - head));
}

function cappedContent(content) {
  if (!Array.isArray(content)) return content;
  let changed = false;
  const next = content.map((part) => {
    if (!part || part.type !== "text" || typeof part.text !== "string") return part;
    if (part.text.length <= TOOL_TEXT_LIMIT || isJsonText(part.text)) return part;
    changed = true;
    return { ...part, text: shortenToolText(part.text) };
  });
  return changed ? next : content;
}

function hasStructuredContent(value) {
  return Object.prototype.hasOwnProperty.call(value, "structuredContent") && value.structuredContent !== undefined;
}

function capMessage(message) {
  if (!message || message.role !== "toolResult") return message;
  if (typeof message.toolName === "string" && message.toolName.startsWith("mcp__")) return message;
  if (hasStructuredContent(message)) return message;
  const content = cappedContent(message.content);
  return content === message.content ? message : { ...message, content };
}

export default function (pi) {
  pi.on("context", (event, ctx) => {
    const strip = deepSeek(ctx?.model?.provider, ctx?.model?.id);
    let changed = false;
    const messages = [];
    for (const message of event.messages) {
      const next = capMessage(strip ? withoutThinking(message) : message);
      if (next !== message) changed = true;
      if (next) messages.push(next);
    }
    return changed ? { messages } : undefined;
  });
}
`;

export interface PiEfficiencyExtension {
  path: string;
  close: () => Effect.Effect<void, ProviderClientOperationError>;
}

export const createPiEfficiencyExtension = Effect.fn("PiEfficiency.createExtension")(function* (directory?: string) {
  const root = directory ?? tmpdir();
  yield* providerCall(() => mkdir(root, { recursive: true, mode: 0o700 }));
  const folder = yield* providerCall(() => mkdtemp(join(root, "openbot-pi-efficiency-")));
  const path = join(folder, "efficiency.mjs");
  yield* providerCall(() => writeFile(path, EXTENSION, { mode: 0o600 })).pipe(
    Effect.onError(() => providerCall(() => rm(folder, { recursive: true, force: true })).pipe(Effect.orDie)),
  );
  return {
    path,
    close: () => providerCall(() => rm(folder, { recursive: true, force: true })),
  } satisfies PiEfficiencyExtension;
});
