/*
 * read-when: Changing the made-up Library that the action tests (open, hand-over, actions) run on.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import type { WatchingAgent } from "../../../../src/contract/library-list.ts";
import type { ActionParts } from "../../../../src/server/library/action-parts.ts";
import { writeAttach } from "../../../../src/server/library/attach.ts";
import type { Launched, Launcher } from "../../../../src/server/library/launch.ts";
import type { DescribedReview } from "../../../../src/server/library/listed-parts.ts";
import { createQueue } from "../../../../src/server/library/requests.ts";
import type { RequestQueue } from "../../../../src/server/library/requests.ts";
import type { FoundHolder, LibrarySites, PlanBound } from "../../../../src/server/library/sites.ts";
import { createStore } from "../../../../src/server/sessions/agent-sessions.ts";
import type { SessionStore } from "../../../../src/server/sessions/agent-sessions.ts";

export const T0: number = Date.parse("2026-09-28T16:00:00.000Z");
export const ME: number = 501;
interface State {
  holder: FoundHolder;
  port: number | null;
  launcherThere: boolean;
  launched: Launched;
}

export interface World {
  readonly dir: string;
  readonly root: string;
  readonly file: string;
  readonly sessions: SessionStore;
  readonly real: RequestQueue;
  readonly queue: ActionParts["queue"] & { append: RequestQueue["append"]; answer: RequestQueue["answer"] };
  readonly parts: ActionParts;
  readonly state: State;
  readonly events: string[];
  readonly lines: string[];
  readonly launches: { id: string; handoff: string; folder: string | null }[];
  described(over?: Partial<DescribedReview>): DescribedReview;
  readonly owners: Map<string, number>;
  writes(): string[];
}

export function iso(ms: number): string {
  return new Date(ms).toISOString();
}

function unused(): never {
  throw new Error("not used by the actions");
}

export function world(t: TestContext): World {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-actions-")));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const root = path.join(dir, "docs");
  fs.mkdirSync(root);
  const file = path.join(root, "page.html");
  fs.writeFileSync(file, "<p>page</p>");

  const sessions = createStore({ dir });
  for (const id of ["s_attached", "s_doc", "s_other"]) sessions.create({ id });
  sessions.writeMonitor("s_attached", { pid: 1, handoff_rev: 0, at: iso(T0) });
  writeAttach(dir, "s_attached", T0);

  const events: string[] = [];
  const lines: string[] = [];
  const launches: { id: string; handoff: string; folder: string | null }[] = [];
  const reviews = new Map<string, DescribedReview>();
  const owners = new Map<string, number>();
  const state: State = {
    holder: { known: true, review: null },
    port: 1483,
    launcherThere: false,
    launched: { ok: true, text: "Launched claude in a new Terminal window." }
  };

  function described(over: Partial<DescribedReview> = {}): DescribedReview {
    const one: DescribedReview = {
      review: "r_doc",
      session: "s_doc",
      display_name: "page.html",
      title: null,
      path: file,
      kind: "static",
      openable: "yes",
      candidate: null,
      origin: null,
      site: { mode: "folder", root, file, url_path: "/page.html", name: null, address: null, worktree: false },
      served_path: file,
      verified_path: null,
      watching: null,
      retired: false,
      last: iso(T0),
      fold: ["r_doc"],
      ...over
    };
    reviews.set(one.review, one);
    return one;
  }

  function bound(name: string, at: string, urlPath: string): PlanBound {
    const site = { root: at, mode: "folder", entry: "index.html", created_at: iso(T0), created_by: "cli", linked_files: {}, mounts: {}, mount_files: [] } as const;
    return { name, site, created: false, urlPath };
  }

  const pages: LibrarySites = {
    answersFrom: unused,
    planOf: unused,
    movedPlanOf: unused,
    worktreeSiteFor: unused,
    siteFor: unused,
    urlPathOf: unused,
    addressOf: (name, urlPath) => (state.port === null ? null : "http://" + name + ".lahe.localhost:" + String(state.port) + urlPath),
    pathUnder: (at, wanted) => (wanted.startsWith(at.site.root + path.sep) ? "/" + path.relative(at.site.root, wanted) : null),
    holderOf: () => {
      events.push("holderOf");
      setImmediate(() => events.push("turn"));
      return state.holder;
    },
    bindPlan: (plan) => {
      events.push("bind " + plan.root);
      return bound(path.basename(plan.root), plan.root, "/" + path.basename(plan.file));
    },
    stamp: (id) => {
      events.push("stamp " + id);
    },
    recordMoved: (id, plan) => {
      events.push("recorded " + id + " " + String(plan?.file));
    }
  };

  const real = createQueue({ dir, bootedAtMs: 0, pidAlive: () => true, log: () => {} });
  const queue: World["queue"] = {
    append: (input, nowMs) => {
      events.push("queue " + String(input.action) + " for " + String(input.for));
      return real.append(input, nowMs);
    },
    answer: (input, nowMs) => real.answer(input, nowMs),
    readAttached: (nowMs) => real.readAttached(nowMs)
  };

  const launcher: Launcher = {
    available: () => state.launcherThere,
    describe: () => ({ direct: state.launcherThere, host: "claude" }),
    launch: (request, handoff, folder) => {
      launches.push({ id: request.id, handoff, folder });
      return Promise.resolve(state.launched);
    }
  };

  const parts: ActionParts = {
    dir,
    reader: {
      describeReview: (id) => {
        events.push("describe " + id);
        setImmediate(() => events.push("turn"));
        return reviews.get(id) ?? null;
      }
    },
    queue,
    sessions,
    pages,
    launcher,
    log: (line) => {
      lines.push(line);
    },
    uid: ME,
    statFile: (name) => {
      fs.statSync(name);
      return { uid: owners.get(name) ?? ME };
    }
  };

  const writes = () => events.filter((one) => /^(bind|stamp|recorded|queue)/.test(one));

  return { dir, root, file, sessions, real, queue, parts, state, events, lines, launches, described, owners, writes };
}


export function watching(session: string): WatchingAgent {
  return { session, name: null, state: "listening", last_active: null };
}
