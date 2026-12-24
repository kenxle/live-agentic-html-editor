/*
 * read-when: Changing lahe serve, or when the helper will not start or restart, or reports its port busy.
 */

import { CLI_EXIT } from "../../contract/agent-commands.ts";
import { DEFAULT_PORT } from "../../contract/helper-address.ts";
import { isSafeId, SAFE_ID } from "../../contract/safe-id.ts";
import { runServe } from "../serve/run-serve.ts";
import type { ServeArgs, ServeSeams } from "../serve/run-serve.ts";
import { streamsOf } from "../server/command.ts";
import type { RunOptions } from "../server/command.ts";

export type ServeOptions = RunOptions & ServeSeams;

export const USAGE: string = [
  "usage: lahe serve [--restart] [--always-on] [--port <n>] [--state-dir <path>] [--review <id>] [--origin <origin>]",
  "",
  "  --restart    replace a helper that is already answering on the port, even when somebody has a",
  "               review page open on it. This is the deliberate override: every other command leaves",
  "               a helper with a live reviewer alone and tells you to run this when they are done.",
  "",
  "  --always-on  never stop when quiet. The login item `lahe install` writes runs the helper this way;",
  "               it still stops if its state directory is removed.",
  "",
  "  --port       the port to bind on 127.0.0.1. Default " + String(DEFAULT_PORT) + ", which is fixed on",
  "               purpose: the page has the port in its script tag and no way to learn a new one.",
  "  --state-dir  where the helper keeps its data. Default $LAHE_STATE_DIR, then",
  "               $XDG_STATE_HOME/lahe, then ~/.local/state/lahe. It must sit outside any checkout.",
  "  --review     a review id to open before the listener answers. Repeatable.",
  "  --origin     an origin to register on those reviews. Repeatable. One review may hold several,",
  "               which is how localhost and 127.0.0.1 stay one review."
].join("\n");

export type ParsedServe =
  | { readonly ok: true; readonly options: ServeArgs }
  | { readonly ok: false; readonly help?: true; readonly message: string };

export function parseArgs(argv: readonly string[]): ParsedServe {
  const reviews: string[] = [];
  const origins: string[] = [];
  let restart: true | undefined;
  let alwaysOn: true | undefined;
  let port: number | undefined;
  let stateDir: string | undefined;
  const list = argv.values();
  for (const arg of list) {
    const equals = arg.startsWith("--") ? arg.indexOf("=") : -1;
    const name = equals === -1 ? arg : arg.slice(0, equals);
    const value = (): string | undefined => (equals === -1 ? list.next().value : arg.slice(equals + 1));
    const missing: ParsedServe = { ok: false, message: name + " takes a value\n\n" + USAGE };
    if (name === "--help" || name === "-h") return { ok: false, help: true, message: USAGE };
    if (name === "--restart") restart = true;
    else if (name === "--always-on") alwaysOn = true;
    else if (name === "--port") {
      const given = value();
      if (given === undefined) return missing;
      port = Number(given);
      if (!Number.isInteger(port) || port < 0 || port > 65535) return { ok: false, message: "--port takes a port number" };
    } else if (name === "--state-dir") {
      stateDir = value();
      if (stateDir === undefined) return missing;
    } else if (name === "--review") {
      const id = value();
      if (id === undefined) return missing;
      if (!isSafeId(id)) {
        return {
          ok: false,
          message:
            "--review takes a safe id, because a review id is a path component. The rule is " +
            String(SAFE_ID) +
            " and the value was " +
            JSON.stringify(id)
        };
      }
      reviews.push(id);
    } else if (name === "--origin") {
      const origin = value();
      if (origin === undefined) return missing;
      origins.push(origin);
    } else return { ok: false, message: "unknown option " + arg + "\n\n" + USAGE };
  }
  return {
    ok: true,
    options: {
      reviews,
      origins,
      ...(restart !== undefined && { restart }),
      ...(alwaysOn !== undefined && { alwaysOn }),
      ...(port !== undefined && { port }),
      ...(stateDir !== undefined && { stateDir })
    }
  };
}

export function run(argv: readonly string[], options: ServeOptions = {}): Promise<number> {
  const streams = streamsOf(options);
  const parsed = parseArgs(argv);
  if (!parsed.ok) {
    if (parsed.help === true) streams.out(parsed.message + "\n");
    else streams.err(parsed.message + "\n");
    return Promise.resolve(parsed.help === true ? CLI_EXIT.OK : CLI_EXIT.BAD_USAGE);
  }
  return runServe(parsed.options, streams, options);
}
