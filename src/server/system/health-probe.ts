/*
 * read-when: Changing how a command waits for a server that is starting.
 */

import { isJsonObject } from "../../contract/json-object.ts";
import { route } from "../../contract/routes.ts";

export const HEALTH_PROBE_TIMEOUT_MS = 5000;

const STARTING_PAUSE_MS = 100;
const ANSWER_MAX_BYTES = 65_536;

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

export async function textUpTo(answer: Response, maxBytes: number): Promise<string | null> {
  if (answer.body === null) return null;
  const body: AsyncIterable<Uint8Array> = answer.body;
  const parts: Uint8Array[] = [];
  let bytes = 0;
  for await (const part of body) {
    bytes += part.byteLength;
    if (bytes > maxBytes) return null;
    parts.push(part);
  }
  return Buffer.concat(parts).toString("utf8");
}

export async function askHealth(host: string, port: number, signal: AbortSignal): Promise<Health | null> {
  const address = host + ":" + String(port);
  try {
    const answer = await fetch("http://" + address + route("health").path, { headers: { host: address }, redirect: "error", signal });
    const text = answer.ok ? await textUpTo(answer, ANSWER_MAX_BYTES) : null;
    return text === null ? null : healthOf(JSON.parse(text));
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
