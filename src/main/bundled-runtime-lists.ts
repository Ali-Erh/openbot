import runtimeLock from "../../native-runtime.lock.json";
import blockedVersions from "../../provider-runtime-blocklist.json";
import { BLOCKED_VERSIONS_URL, REMOTE_RUNTIME_LOCK_URL } from "./provider-runtime-releases";

type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

const BUNDLED_LISTS = new Map<string, unknown>([
  [BLOCKED_VERSIONS_URL, blockedVersions],
  [REMOTE_RUNTIME_LOCK_URL, runtimeLock],
]);

export function withBundledRuntimeLists(send: Fetch): Fetch {
  return async (input, init) => {
    const list = BUNDLED_LISTS.get(input instanceof Request ? input.url : String(input));
    return list === undefined ? send(input, init) : Response.json(list);
  };
}
