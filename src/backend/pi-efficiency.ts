import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { type ProviderClientOperationError, providerCall } from "./provider-client-effects";

const EXTENSION = `const DEEPSEEK_PROVIDERS = new Set(["deepseek"]);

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

export default function (pi) {
  pi.on("context", (event, ctx) => {
    if (!deepSeek(ctx?.model?.provider, ctx?.model?.id)) return undefined;
    let changed = false;
    const messages = [];
    for (const message of event.messages) {
      const next = withoutThinking(message);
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
