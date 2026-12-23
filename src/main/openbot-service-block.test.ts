import type { LookupOptions } from "node:dns";
import { describe, expect, it, vi } from "vitest";
import {
  guardedFetch,
  guardNodeLookups,
  isOpenBotServiceHost,
  isOpenBotServiceUrl,
  OPENBOT_SERVICE_RESOLVER_RULES,
} from "./openbot-service-block";

vi.mock("electron", () => ({ app: {}, net: {}, shell: {} }));

describe("OpenBot service block", () => {
  it.each(["openbot.run", "api.openbot.run", "Analytics.OpenBot.Run.", "signal.openbot.run", "a.openbot.site"])(
    "blocks %s",
    (host) => expect(isOpenBotServiceHost(host)).toBe(true),
  );

  it.each(["api.anthropic.com", "chatgpt.com", "github.com", "notopenbot.run", "openbot.run.example.com", "127.0.0.1"])(
    "allows %s",
    (host) => expect(isOpenBotServiceHost(host)).toBe(false),
  );

  it("reads the host of a URL, not its text", () => {
    expect(isOpenBotServiceUrl("wss://signal.openbot.run/v1/signal")).toBe(true);
    expect(isOpenBotServiceUrl("https://user@api.openbot.run:443/x")).toBe(true);
    expect(isOpenBotServiceUrl("https://example.com/?u=https://openbot.run")).toBe(false);
    expect(isOpenBotServiceUrl("openbot-app://app/index.html")).toBe(false);
  });

  it("covers each domain and its subdomains in the browser engine", () => {
    expect(OPENBOT_SERVICE_RESOLVER_RULES).toBe(
      "MAP openbot.run ~NOTFOUND, MAP *.openbot.run ~NOTFOUND, MAP openbot.site ~NOTFOUND, MAP *.openbot.site ~NOTFOUND",
    );
  });

  it("stops a blocked fetch before it is sent and passes the others", async () => {
    const send = vi.fn(async () => new Response("ok"));
    const guarded = guardedFetch(send);
    await expect(guarded("https://api.openbot.run/v1")).rejects.toThrow("fetch failed");
    await expect(guarded(new URL("https://analytics.openbot.run/api/track"))).rejects.toThrow("fetch failed");
    await expect(guarded(new Request("https://openbot.run/"))).rejects.toThrow("fetch failed");
    expect(send).not.toHaveBeenCalled();
    await expect(guarded("https://api.anthropic.com/")).resolves.toBeInstanceOf(Response);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("stops blocked Node lookups and passes the others", async () => {
    const lookup = vi.fn((_host: string, _options: LookupOptions, done: (error: null, address: string) => void) =>
      done(null, "192.0.2.1"),
    );
    const lookupPromise = vi.fn(async (_host: string, _options: LookupOptions) => ({
      address: "192.0.2.1",
      family: 4,
    }));
    const target = { lookup, promises: { lookup: lookupPromise } };
    guardNodeLookups(target);
    const answer = (host: string) =>
      new Promise((resolve) => target.lookup(host, {}, (error, address) => resolve(error ?? address)));
    expect(await answer("signal.openbot.run")).toMatchObject({ code: "ENOTFOUND" });
    expect(lookup).not.toHaveBeenCalled();
    expect(await answer("api.anthropic.com")).toBe("192.0.2.1");
    await expect(target.promises.lookup("api.openbot.run", {})).rejects.toMatchObject({ code: "ENOTFOUND" });
    await expect(target.promises.lookup("github.com", {})).resolves.toMatchObject({ family: 4 });
  });
});
