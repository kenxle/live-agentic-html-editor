/*
 * read-when: Changing how lahe monitor --codex starts its watcher and returns.
 */

import childProcess from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { CLI_EXIT } from "../../contract/agent-commands.ts";
import { isJsonObject } from "../../contract/json-object.ts";
import { createStore } from "../../server/sessions/agent-sessions.ts";
import type { SessionStore } from "../../server/sessions/agent-sessions.ts";
import { handoffRev, pidAlive } from "../../server/sessions/liveness.ts";
import { monitorHolds } from "../../server/sessions/monitor-holder.ts";
import { whyOf } from "../../server/store/found-file.ts";
import { ensureAgentSessionDir, FILE_MODE } from "../../server/store/state-dir.ts";
import { CLONE } from "../server/clone.ts";
import type { Streams } from "../server/command.ts";
import { canQueue, probeDaemon, QUEUE_LIMIT_MS } from "./codex-queue.ts";
import { codexRegistry, isThreadId } from "./codex-registry.ts";
import type { CodexRegistry, Registry } from "./codex-registry.ts";
import type { WatchArgs } from "./watch-args.ts";
import { endingOf } from "./watch-set.ts";
import type { Watched } from "./watch-set.ts";

const WORKER = path.join(CLONE, "src", "cli", "watch", "codex-worker.ts");
const LOCK_WAIT_MS = QUEUE_LIMIT_MS + 20000;
const START_LIMIT_MS = 40000;
const SAYS = "lahe monitor --codex: ";
const NEEDS = ". Requires codex queue and access to the existing local Codex daemon. No foreground wait was started.\n";

export interface CodexSeams {
  readonly canQueue?: typeof canQueue | undefined;
  readonly probeDaemon?: typeof probeDaemon | undefined;
}

type Asked = { readonly state: "watch"; readonly sessions: readonly Watched[] } | { readonly state: "end"; readonly code: number };

function askedFor(args: WatchArgs, store: SessionStore, streams: Streams): Asked {
  const sessions: Watched[] = [];
  let code: number = CLI_EXIT.SESSION_TAKEN_OVER;
  for (const id of args.sessions) {
    const session = store.read(id);
    if (session === null) throw new Error("session " + id + " is unknown");
    const rev = handoffRev(session);
    if (session.closed_at) {
      code = CLI_EXIT.SESSION_CLOSED;
      streams.err(SAYS + "session " + id + " is closed; skipping it\n");
    } else if ((args.handoffRevisions.get(id) ?? rev) !== rev) {
      code = CLI_EXIT.SESSION_TAKEN_OVER;
      streams.err(SAYS + "session " + id + " changed hands; skipping this stale request\n");
    } else sessions.push({ id, handoffRev: rev });
  }
  return sessions.length > 0 ? { state: "watch", sessions } : { state: "end", code };
}

function stillOpen(store: SessionStore, sessions: readonly Watched[]): readonly Watched[] {
  return sessions.filter((one) => endingOf(store, one) === null);
}

function holderOf(store: SessionStore, one: Watched, thread: string): { readonly pid: number; readonly isThreads: boolean } | null {
  const beat = store.readMonitor(one.id);
  const pid = monitorHolds(beat, one.handoffRev, process.pid, { nowMs: Date.now() });
  return pid === null ? null : { pid, isThreads: beat?.codex_thread === thread };
}

function runningWatcher(store: SessionStore, registry: Registry | null, thread: string): number | null {
  if (registry === null || registry.pid === null || !pidAlive(registry.pid)) return null;
  const watches = stillOpen(store, registry.sessions).some((one) => {
    const holder = holderOf(store, one, thread);
    return holder?.pid === registry.pid && holder.isThreads;
  });
  return watches ? registry.pid : null;
}

function addTo(registry: CodexRegistry, current: Registry, store: SessionStore, sessions: readonly Watched[]): void {
  const kept = stillOpen(store, current.sessions).filter((one) => !sessions.some((other) => other.id === one.id));
  registry.write({ pid: current.pid, sessions: [...kept, ...sessions] });
}

function startWorker(args: WatchArgs, dir: string, thread: string, sessions: readonly Watched[], env: NodeJS.ProcessEnv, streams: Streams): Promise<number> {
  const [first] = sessions;
  if (first === undefined) return Promise.resolve(CLI_EXIT.SESSION_TAKEN_OVER);
  const logPath = path.join(ensureAgentSessionDir(dir, first.id), "codex-monitor.log");
  const log = fs.openSync(logPath, "a", FILE_MODE);
  const argv = [
    WORKER, thread, ...sessions.flatMap((one) => ["--session", one.id]),
    "--interval", String(args.intervalSeconds), "--state-dir", dir
  ];
  let child: childProcess.ChildProcess;
  try {
    child = childProcess.spawn(process.execPath, argv, { env, detached: true, stdio: ["ignore", "ignore", log, "ipc"] });
  } finally {
    fs.closeSync(log);
  }
  return new Promise((resolve) => {
    const finish = (failed: string | null): void => {
      clearTimeout(timer);
      child.removeAllListeners();
      child.on("error", () => undefined);
      if (child.connected) child.disconnect();
      child.unref();
      if (failed === null) {
        streams.out(
          "Lahe's Codex watcher is active. It queues real feedback to this conversation and uses no model calls while idle. End this turn when your work is done.\n"
        );
      } else streams.err(SAYS + failed + ". See " + logPath + "\n");
      resolve(failed === null ? CLI_EXIT.OK : CLI_EXIT.BAD_USAGE);
    };
    const timer = setTimeout(finish, START_LIMIT_MS, "watcher startup timed out");
    child.once("message", (message) => {
      if (isJsonObject(message) && message["ready"] === true) finish(null);
    });
    child.once("error", (error) => {
      finish(error.message);
    });
    child.once("exit", (code) => {
      finish("watcher exited with code " + String(code));
    });
  });
}

export async function startCodexWatcher(
  args: WatchArgs,
  dir: string,
  streams: Streams,
  env: NodeJS.ProcessEnv,
  seams: CodexSeams = {}
): Promise<number> {
  const thread = env["CODEX_THREAD_ID"] || env["CODEX_SESSION_ID"];
  if (!isThreadId(thread)) {
    streams.err(SAYS + "CODEX_THREAD_ID must name the current Codex conversation. No foreground wait was started.\n");
    return CLI_EXIT.BAD_USAGE;
  }
  const store = createStore({ dir });
  const registry = codexRegistry(dir, thread);
  let unlock: (() => void) | null = null;
  try {
    unlock = await registry.lock(LOCK_WAIT_MS);
    const current = registry.read();
    const asked = askedFor(args, store, streams);
    if (asked.state === "end") return asked.code;
    const running = runningWatcher(store, current, thread);
    for (const one of asked.sessions) {
      const holder = holderOf(store, one, thread);
      if (holder !== null && !(holder.isThreads && holder.pid === running)) {
        throw new Error("session " + one.id + " already has another live monitor; stop it before changing hosts");
      }
    }
    if (current !== null && running !== null) {
      addTo(registry, current, store, asked.sessions);
      streams.out("Lahe's Codex watcher is already active for this conversation; its session list is updated. End this turn when your work is done.\n");
      return CLI_EXIT.OK;
    }
    const unable = await (seams.canQueue ?? canQueue)(env);
    if (unable !== null) throw new Error(unable);
    await (seams.probeDaemon ?? probeDaemon)(env);
    const sessions = stillOpen(store, asked.sessions);
    if (sessions.length === 0) {
      streams.err(SAYS + "a session closed or changed hands during startup; do not re-arm this stale request.\n");
      return CLI_EXIT.SESSION_TAKEN_OVER;
    }
    registry.write({ pid: null, sessions });
    return await startWorker(args, dir, thread, sessions, env, streams);
  } catch (error) {
    streams.err(SAYS + whyOf(error) + NEEDS);
    return CLI_EXIT.BAD_USAGE;
  } finally {
    unlock?.();
  }
}
