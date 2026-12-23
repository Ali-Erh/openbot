import dns, { type LookupAddress, type LookupOptions } from "node:dns";
import { syncBuiltinESMExports } from "node:module";
import { app, net, shell } from "electron";

const OPENBOT_SERVICE_DOMAINS = ["openbot.run", "openbot.site"];

export const OPENBOT_SERVICE_RESOLVER_RULES = OPENBOT_SERVICE_DOMAINS.flatMap((domain) => [
  `MAP ${domain} ~NOTFOUND`,
  `MAP *.${domain} ~NOTFOUND`,
]).join(", ");

export function isOpenBotServiceHost(hostname: string): boolean {
  const name = hostname.toLowerCase().replace(/\.+$/u, "");
  return OPENBOT_SERVICE_DOMAINS.some((domain) => name === domain || name.endsWith(`.${domain}`));
}

export function isOpenBotServiceUrl(value: string): boolean {
  const url = URL.parse(value);
  return url !== null && isOpenBotServiceHost(url.hostname);
}

export class OpenBotServiceBlockedError extends Error {
  readonly code = "ENOTFOUND";

  constructor() {
    super("This build does not connect to OpenBot servers.");
    this.name = "OpenBotServiceBlockedError";
  }
}

type FetchInput = string | URL | Request;

function requestUrl(input: FetchInput): string {
  if (typeof input === "string") return input;
  return input instanceof URL ? input.href : input.url;
}

export function guardedFetch<Init>(
  send: (input: FetchInput, init?: Init) => Promise<Response>,
): (input: FetchInput, init?: Init) => Promise<Response> {
  return async (input, init) => {
    if (isOpenBotServiceUrl(requestUrl(input))) {
      throw new TypeError("fetch failed", { cause: new OpenBotServiceBlockedError() });
    }
    return send(input, init);
  };
}

type LookupCallback = (
  error: NodeJS.ErrnoException | null,
  address?: string | LookupAddress[],
  family?: number,
) => void;

interface NodeLookups {
  lookup(hostname: string, options: LookupOptions, callback: LookupCallback): void;
  promises: { lookup(hostname: string, options: LookupOptions): Promise<LookupAddress | LookupAddress[]> };
}

export function guardNodeLookups(target: NodeLookups): void {
  const lookup = target.lookup;
  const guarded = (hostname: string, options: LookupOptions | LookupCallback, callback?: LookupCallback): void => {
    const done = typeof options === "function" ? options : callback;
    if (!done) throw new TypeError("A lookup needs a callback.");
    if (isOpenBotServiceHost(hostname)) {
      process.nextTick(() => done(new OpenBotServiceBlockedError()));
      return;
    }
    lookup(hostname, typeof options === "function" ? {} : options, done);
  };
  Object.assign(target, { lookup: Object.assign(guarded, lookup) });
  const lookupPromise = target.promises.lookup;
  Object.assign(target.promises, {
    lookup: async (hostname: string, options?: LookupOptions) => {
      if (isOpenBotServiceHost(hostname)) throw new OpenBotServiceBlockedError();
      return lookupPromise(hostname, options ?? {});
    },
  });
}

export function blockOpenBotServices(): void {
  app.commandLine.appendSwitch("host-resolver-rules", OPENBOT_SERVICE_RESOLVER_RULES);
  app.on("session-created", (created) => {
    created.webRequest.onBeforeRequest((details, callback) => callback({ cancel: isOpenBotServiceUrl(details.url) }));
  });
  guardNodeLookups(dns);
  syncBuiltinESMExports();
  globalThis.fetch = Object.assign(guardedFetch(globalThis.fetch), globalThis.fetch);
  const netFetch = net.fetch.bind(net);
  net.fetch = guardedFetch((input, init?: Parameters<typeof net.fetch>[1]) =>
    netFetch(input instanceof URL ? input.href : input, init),
  );
  const openExternal = shell.openExternal.bind(shell);
  shell.openExternal = async (url, options) => {
    if (isOpenBotServiceUrl(url)) throw new OpenBotServiceBlockedError();
    await openExternal(url, options);
  };
}
