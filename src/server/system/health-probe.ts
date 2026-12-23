/*
 * read-when: Changing how a command waits for a server that is starting.
 */

import { isJsonObject } from "../../contract/json-object.ts";
import { route } from "../../contract/routes.ts";

export const HEALTH_PROBE_TIMEOUT_MS = 5000;

const STARTING_PAUSE_MS = 100;

export interface Health {
  readonly ok: true;
  readonly starting?: unknown;
  readonly version?: unknown;
  readonly api?: unknown;
  readonly service_contract?: unknown;
  readonly started_at?: unknown;
  readonly catalog_seen_at?: unknown;
  readonly always_on?: unknown;
  readonly state_id?: unknown;
}

function healthOf(value: unknown): Health | null {
  return isJsonObject(value) && value["ok"] === true ? { ...value, ok: true } : null;
}

export async function askHealth(host: string, port: number, signal: AbortSignal): Promise<Health | null> {
  const address = host + ":" + String(port);
  try {
    const answer = await fetch("http://" + address + route("health").path, { headers: { host: address }, signal });
    return answer.ok ? healthOf(await answer.json()) : null;
  } catch {
    return null;
  }
}

export async function probeHealth(
  host: string,
  port: number,
  options: { readonly timeoutMs?: number | undefined } = {}
): Promise<Health | null> {
  const signal = AbortSignal.timeout(options.timeoutMs ?? HEALTH_PROBE_TIMEOUT_MS);
  for (;;) {
    const health = await askHealth(host, port, signal);
    if (health?.starting !== true) return health;
    await new Promise((resolve) => {
      setTimeout(resolve, STARTING_PAUSE_MS);
    });
  }
}
