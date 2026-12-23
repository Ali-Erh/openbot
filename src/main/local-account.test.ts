import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { runCauseEffect } from "../backend/effect-boundary";
import { CentralAuthManager } from "./central-auth-manager";
import { createLocalAccount } from "./local-account";

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "openbot-local-account-"));
});
afterEach(() => rm(folder, { recursive: true, force: true }));

it("opens the workspace with a local account and sends nothing", async () => {
  const fetch = vi.fn(async () => new Response(null, { status: 500 }));
  const open = () =>
    new CentralAuthManager({
      apiUrl: "https://account-service.invalid",
      storagePath: join(folder, "session.bin"),
      encrypt: (value) => Buffer.from(value),
      decrypt: (value) => value.toString("utf8"),
      fetch,
      localAccount: createLocalAccount(join(folder, "account.json")),
    });
  const first = open();
  const started = await runCauseEffect(first.initialize());
  expect(started).toMatchObject({ status: "signed_in", user: { name: null, analyticsEnabled: false } });
  await runCauseEffect(first.updateName("Dana"));
  expect(await runCauseEffect(first.logout())).toMatchObject({ status: "signed_in" });
  await expect(runCauseEffect(first.listAccountSessions())).rejects.toThrow();

  const second = open();
  const restarted = await runCauseEffect(second.initialize());
  expect(restarted).toEqual({ status: "signed_in", user: { ...first.getSignedInUser() } });
  expect(second.getSignedInUser().name).toBe("Dana");
  expect(fetch).not.toHaveBeenCalled();
});
