/*
 * read-when: Changing the environment a test uses to start a server without the lahe command.
 */

import { DEFAULT_PORT } from "../contract/helper-address.ts";
import { isJsonObject } from "../contract/json-object.ts";
import { serve } from "./main.ts";
import type { ServeOptions } from "./main.ts";

type Env = Readonly<Record<string, string | undefined>>;

function portIn(argv: readonly string[]): string | null {
  let port: string | null = null;
  for (const [index, arg] of argv.entries()) {
    const next = argv[index + 1];
    if (arg === "--port" && next !== undefined) port = next;
    else if (arg.startsWith("--port=")) port = arg.slice("--port=".length);
  }
  return port;
}

function listed(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");
}

function sessionsIn(value: string | undefined): Record<string, string> | null {
  if (value === undefined || value === "") return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!isJsonObject(parsed)) return null;
    return Object.fromEntries(Object.entries(parsed).flatMap(([id, session]) => (typeof session === "string" ? [[id, session]] : [])));
  } catch {
    return null;
  }
}

export function optionsFrom(argv: readonly string[], env: Env): ServeOptions {
  const port = Number(portIn(argv) ?? (env["LAHE_PORT"] || Number.NaN));
  return {
    port: Number.isNaN(port) ? DEFAULT_PORT : port,
    stateDir: env["LAHE_STATE_DIR"],
    reviews: listed(env["LAHE_REVIEWS"]),
    origins: listed(env["LAHE_ALLOWED_ORIGINS"]),
    reviewSessions: sessionsIn(env["LAHE_REVIEW_SESSIONS"])
  };
}

export async function startFromEnvironment(): Promise<void> {
  try {
    const server = await serve({
      ...optionsFrom(process.argv.slice(2), process.env),
      onSelfStop: () => process.exit(0)
    });
    if (process.send === undefined) return;
    process.once("disconnect", () => {
      void server.close().then(() => process.exit(0));
    });
  } catch (error) {
    process.stderr.write("lahe serve: " + (error instanceof Error ? (error.stack ?? error.message) : String(error)) + "\n");
    process.exit(1);
  }
}

if (import.meta.main) void startFromEnvironment();
