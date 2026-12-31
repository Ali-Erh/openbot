import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { type ProviderClientOperationError, providerCall } from "./provider-client-effects";

const EXTENSION = `const TOOL_TEXT_LIMIT = 16000;

function deepSeek(provider, model) {
  const providerName = typeof provider === "string" ? provider.toLowerCase() : "";
  if (providerName.includes("deepseek")) return true;
  const id = typeof model === "string" ? model.toLowerCase() : "";
  return id.includes("deepseek");
}

function withoutSerializedThinking(text) {
  if (!text.includes("[Assistant thinking]: ")) return text;
  let start = -1;
  let end = -1;
  if (text.startsWith("<conversation>\\n")) {
    start = "<conversation>\\n".length;
    end = text.indexOf("\\n</conversation>\\n", start);
  } else {
    const instructions = "\\n# Instructions\\nThe messages above are earlier context from an ongoing conversation.";
    const marker = text.indexOf(instructions);
    if (text.startsWith("# Conversation\\n") && marker >= 0) {
      start = "# Conversation\\n".length;
      end = marker;
    }
  }
  if (start < 0 || end < start) return text;
  const conversation = text.slice(start, end);
  const stripped = conversation
    .replace(/^\\[Assistant thinking\\]: [\\s\\S]*?(?:\\n\\n(?=(?:\\[User\\]|\\[Assistant\\]|\\[Assistant thinking\\]|\\[Assistant tool calls\\]|\\[Tool result\\]): )|$)/gu, "")
    .replace(/\\n\\n\\[Assistant thinking\\]: [\\s\\S]*?(?=\\n\\n(?:\\[User\\]|\\[Assistant\\]|\\[Assistant thinking\\]|\\[Assistant tool calls\\]|\\[Tool result\\]): |$)/gu, "");
  if (stripped === conversation) return text;
  return text.slice(0, start) + stripped + text.slice(end);
}

function withoutPromptThinking(message) {
  if (typeof message.content === "string") {
    const content = withoutSerializedThinking(message.content);
    return content === message.content ? message : { ...message, content };
  }
  if (!Array.isArray(message.content)) return message;
  let changed = false;
  const content = message.content.map((part) => {
    if (!part || part.type !== "text" || typeof part.text !== "string") return part;
    const text = withoutSerializedThinking(part.text);
    if (text === part.text) return part;
    changed = true;
    return { ...part, text };
  });
  return changed ? { ...message, content } : message;
}

function withoutThinking(message) {
  if (!message) return message;
  if (message.role === "user") return withoutPromptThinking(message);
  if (message.role !== "assistant" || !Array.isArray(message.content)) return message;
  const content = message.content.filter((part) => part?.type !== "thinking" && part?.type !== "reasoning");
  if (content.length === message.content.length) return message;
  if (content.length === 0) return null;
  return { ...message, content };
}

function shortenedNote(total) {
  return "\\n[OpenBot shortened this tool output from " + total + " characters. To see more, narrow the command or redirect output to a file and read only the part you need.]\\n";
}

function shortenedText(text) {
  if (text.length <= TOOL_TEXT_LIMIT) return text;
  const note = shortenedNote(text.length);
  const room = TOOL_TEXT_LIMIT - note.length;
  if (room <= 0) return text.slice(0, TOOL_TEXT_LIMIT);
  const head = Math.floor(room * 0.75);
  return text.slice(0, head) + note + text.slice(-(room - head));
}

function cappedContent(content) {
  if (typeof content === "string") return shortenedText(content);
  if (!Array.isArray(content)) return content;
  let total = 0;
  for (const part of content) {
    if (part && part.type === "text" && typeof part.text === "string") total += part.text.length;
  }
  if (total <= TOOL_TEXT_LIMIT) return content;
  const note = shortenedNote(total);
  const room = TOOL_TEXT_LIMIT - note.length;
  if (room <= 0) {
    let remaining = TOOL_TEXT_LIMIT;
    const next = [];
    for (const part of content) {
      if (!part || part.type !== "text" || typeof part.text !== "string") {
        next.push(part);
        continue;
      }
      if (remaining <= 0) continue;
      const text = part.text.slice(0, remaining);
      remaining -= text.length;
      next.push({ ...part, text });
    }
    return next;
  }
  const headBudget = Math.floor(room * 0.75);
  const tailBudget = room - headBudget;
  const tailStart = total - tailBudget;
  let offset = 0;
  let inserted = false;
  const next = [];
  for (const part of content) {
    if (!part || part.type !== "text" || typeof part.text !== "string") {
      next.push(part);
      continue;
    }
    const start = offset;
    const end = start + part.text.length;
    offset = end;
    const headEnd = Math.min(end, headBudget);
    const headText = headEnd > start ? part.text.slice(0, headEnd - start) : "";
    const tailFrom = Math.max(start, tailStart);
    const tailText = end > tailFrom ? part.text.slice(tailFrom - start) : "";
    if (headText && tailText) {
      next.push({ ...part, text: headText + note + tailText });
      inserted = true;
    } else if (headText) {
      next.push({ ...part, text: headText });
    } else if (tailText) {
      if (!inserted) {
        next.push({ type: "text", text: note });
        inserted = true;
      }
      next.push({ ...part, text: tailText });
    }
  }
  return next;
}

function capMessage(message) {
  if (!message || message.role !== "toolResult") return message;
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
  pi.on("session_before_compact", (event, ctx) => {
    if (!deepSeek(ctx?.model?.provider, ctx?.model?.id)) return undefined;
    const preparation = event?.preparation;
    if (!preparation || typeof preparation !== "object") return undefined;
    for (const key of ["messagesToSummarize", "turnPrefixMessages"]) {
      const messages = preparation[key];
      if (!Array.isArray(messages)) continue;
      const next = [];
      for (const message of messages) {
        const stripped = withoutThinking(message);
        if (stripped) next.push(stripped);
      }
      if (next.length !== messages.length || next.some((message, index) => message !== messages[index])) {
        preparation[key] = next;
      }
    }
    return undefined;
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
