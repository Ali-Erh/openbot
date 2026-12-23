import { randomUUID } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import type { CentralAuthUser } from "@openbot/contracts/ipc";
import { isMissingFileError } from "../backend/file-errors";
import { decodeCentralAuthUser } from "./central-auth-records";

export interface LocalAccount {
  load(): CentralAuthUser;
  save(user: CentralAuthUser): void;
}

export function createLocalAccount(path: string): LocalAccount {
  const save = (user: CentralAuthUser) => {
    const temporaryPath = `${path}.${randomUUID()}.tmp`;
    writeFileSync(temporaryPath, JSON.stringify(user), { mode: 0o600 });
    renameSync(temporaryPath, path);
  };
  return {
    save,
    load: () => {
      try {
        return decodeCentralAuthUser(JSON.parse(readFileSync(path, "utf8")));
      } catch (error) {
        if (!isMissingFileError(error)) throw error;
      }
      const user: CentralAuthUser = {
        id: randomUUID(),
        email: "local@openbot.invalid",
        name: null,
        avatarUrl: null,
        analyticsEnabled: false,
      };
      save(user);
      return user;
    },
  };
}
