/*
 * read-when: Changing src/server/store/review-changes.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { createEventLog } from "../../../../src/server/store/event-log.ts";
import type { EventLog } from "../../../../src/server/store/event-log.ts";
import { createReadyFile } from "../../../../src/server/store/ready-file.ts";
import type { ReadyReview } from "../../../../src/server/store/ready-file.ts";
import { createReviewChanges } from "../../../../src/server/store/review-changes.ts";
import type { ReviewChanges, ReviewWrite } from "../../../../src/server/store/review-changes.ts";
import { createReviewShelf } from "../../../../src/server/store/review-shelf.ts";
import type { ReviewShelf } from "../../../../src/server/store/review-shelf.ts";

const AT = "2026-12-20T12:00:00.000Z";
const PORT_ORIGIN = "http://127.0.0.1:40001";
const NOTHING: ReviewWrite = { adopt: null, origins: [], paths: null, only: false, source: null };

interface Process {
  readonly log: EventLog;
  readonly shelf: ReviewShelf;
  readonly changes: ReviewChanges;
  readonly ended: string[];
  settle(): void;
}

interface Rig {
  readonly dir: string;
  readonly lines: string[];
  start(load?: boolean): Process;
  meta(id: string): Record<string, unknown>;
  events(id: string): Record<string, unknown>[];
}

function rig(t: TestContext): Rig {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-changes-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const lines: string[] = [];
  t.mock.method(console, "error", () => undefined);

  function start(load = false): Process {
    const log = createEventLog({ dir, onHelperLog: (line) => lines.push(line) });
    let held: ReviewShelf | null = null;
    const ready = createReadyFile({ dir, log, reviews: (): Iterable<ReadyReview> => held?.all() ?? [] });
    const shelf = createReviewShelf({ dir, log, ready, now: () => Date.parse(AT) });
    held = shelf;
    const ended: string[] = [];
    const changes = createReviewChanges({ dir, shelf, now: () => Date.parse(AT), ended: (id) => {
      ended.push(id);
    } });
    if (load) {
      const steps = shelf.loading(Infinity);
      while (steps.next().done !== true) continue;
      ready.write({ port: 1 });
    }
    return { log, shelf, changes, ended, settle: () => {
      ready.stop();
    } };
  }

  function object(text: string): Record<string, unknown> {
    const value: unknown = JSON.parse(text);
    assert.ok(typeof value === "object" && value !== null);
    return { ...value };
  }

  return {
    dir,
    lines,
    start,
    meta: (id) => object(fs.readFileSync(path.join(dir, "reviews", id, "meta.json"), "utf8")),
    events: (id) =>
      fs
        .readFileSync(path.join(dir, "reviews", id, "events.jsonl"), "utf8")
        .split("\n")
        .filter((line) => line !== "")
        .map(object)
  };
}

function kinds(r: Rig, id: string): unknown[] {
  return r.events(id).map((event) => event["event"]);
}

function writesTo(t: TestContext): (part: string) => number {
  const written = t.mock.method(fs, "writeFileSync");
  const appended = t.mock.method(fs, "appendFileSync");
  return (part) => {
    const calls = part.endsWith(".jsonl") ? appended.mock.calls : written.mock.calls;
    return calls.filter((call) => String(call.arguments[0]).includes(part)).length;
  };
}

function full(t: TestContext, part: string): () => void {
  const failing = (real: (...args: never[]) => unknown) => (...args: unknown[]) => {
    if (String(args[0]).includes(part)) throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" });
    Reflect.apply(real, fs, args);
  };
  const realWrite = fs.writeFileSync;
  const realAppend = fs.appendFileSync;
  const write = t.mock.method(fs, "writeFileSync", failing(realWrite));
  const append = t.mock.method(fs, "appendFileSync", failing(realAppend));
  return () => {
    write.mock.restore();
    append.mock.restore();
  };
}

test("made: an id, a token, the created event and one origin event each, in that order", (t) => {
  const r = rig(t);
  const { changes } = r.start();
  const made = changes.create({ origins: [PORT_ORIGIN, "null", PORT_ORIGIN, ""], notes: true, agent_session_id: "s1" });
  assert.match(made.id, /^r[0-9a-f]{12}$/);
  assert.match(made.token, /^[0-9a-f]{64}$/);
  assert.equal(made.created_at, AT);
  assert.deepEqual(made.origins, [PORT_ORIGIN, "null"]);
  assert.deepEqual(kinds(r, made.id), ["review.created", "origin.registered", "origin.registered"]);
  const [created] = r.events(made.id);
  assert.equal(created?.["token"], made.token);
  assert.equal(created["agent_session_id"], "s1");
  assert.equal(created["notes"], true);
  assert.deepEqual(Object.keys(r.meta(made.id)), [
    "id", "token", "origins", "target_path", "target_paths", "source_path",
    "agent_session_id", "only_recorded_pages", "notes", "created_at"
  ]);
});

test("made again under a held id: the same token, with the new origins and paths", (t) => {
  const r = rig(t);
  const { changes } = r.start();
  const first = changes.create({ id: "r1", target_path: "/x/a.html" });
  const again = changes.create({ id: "r1", origins: ["null"], target_path: "/x/b.html", only_recorded_pages: true });
  assert.equal(again.token, first.token);
  assert.deepEqual(again.target_paths, ["/x/a.html", "/x/b.html"]);
  assert.equal(again.target_path, "/x/b.html");
  assert.equal(again.only_recorded_pages, true);
  assert.equal(changes.create({ id: "r1" }).only_recorded_pages, true, "nothing here unsets it");
});

test("a review of another session is refused, and nothing is written", (t) => {
  const r = rig(t);
  const { changes } = r.start();
  changes.create({ id: "r1", agent_session_id: "s_one" });
  assert.throws(() => changes.create({ id: "r1", agent_session_id: "s_two", origins: ["null"] }), {
    message: "review r1 belongs to agent session s_one, not s_two"
  });
  assert.deepEqual(r.meta("r1")["origins"], []);
});

test("adopt: a legacy review joins the session once; meta and log both say so", (t) => {
  const r = rig(t);
  const { changes, log } = r.start();
  changes.create({ id: "old", target_path: "/x/doc.html" });
  assert.equal(changes.adopt("old", "s_agent").agent_session_id, "s_agent");
  changes.adopt("old", "s_agent");
  assert.equal(r.meta("old")["agent_session_id"], "s_agent");
  assert.equal(kinds(r, "old").filter((kind) => kind === "review.adopted").length, 1);
  assert.equal(log.read("old").length, 2);
});

test("adopt: create with adopt takes a legacy review, and without it still refuses", (t) => {
  const r = rig(t);
  const { changes } = r.start();
  changes.create({ id: "old" });
  assert.throws(() => changes.create({ id: "old", agent_session_id: "s_agent" }), /belongs to agent session legacy/);
  assert.equal(changes.create({ id: "old", agent_session_id: "s_agent", adopt: true }).agent_session_id, "s_agent");
});

test("adopt: a real owner stands, and only into a safe session id", (t) => {
  const r = rig(t);
  const { changes } = r.start();
  changes.create({ id: "mine", agent_session_id: "s_one" });
  assert.throws(() => changes.adopt("mine", "s_two"), /belongs to agent session s_one, not s_two/);
  assert.equal(r.meta("mine")["agent_session_id"], "s_one");
  changes.create({ id: "old" });
  for (const bad of ["a/b", "legacy", ""]) assert.throws(() => changes.adopt("old", bad), { message: "adopt needs an agent session id" });
  assert.throws(() => changes.adopt("none", "s_one"), { message: "no review none" });
  assert.deepEqual(kinds(r, "old"), ["review.created"]);
});

test("adopt: a meta.json lost after adoption is made again from the log with the new owner", (t) => {
  const r = rig(t);
  const { changes } = r.start();
  changes.create({ id: "old" });
  changes.adopt("old", "s_agent");
  fs.unlinkSync(path.join(r.dir, "reviews", "old", "meta.json"));
  assert.equal(r.start().shelf.load("old")?.agent_session_id, "s_agent");
});

test("only a loopback http origin is ever removed", (t) => {
  const r = rig(t);
  const { changes, shelf } = r.start();
  const held = ["http://localhost:3000", "https://docs.example.test", "null", "https://localhost:4443"];
  changes.create({ id: "guard", origins: held });
  for (const origin of held.slice(1)) assert.throws(() => changes.removeOrigin("guard", origin), /only a loopback http origin/);
  assert.deepEqual(shelf.get("guard")?.origins, held);
  changes.removeOrigin("guard", "http://127.0.0.1:9");
  assert.equal(kinds(r, "guard").includes("origin.removed"), false);
  assert.throws(() => changes.removeOrigin("none", PORT_ORIGIN), /removeOrigin: no review named "none"/);
  assert.throws(() => changes.registerOrigin("none", "null"), /registerOrigin: no review named "none"/);
});

test("an origin removed and then registered again is held after it is made again from the log", (t) => {
  const r = rig(t);
  const { changes } = r.start();
  changes.create({ id: "order", origins: [PORT_ORIGIN] });
  assert.deepEqual(changes.removeOrigin("order", PORT_ORIGIN).origins, []);
  changes.registerOrigin("order", PORT_ORIGIN);
  fs.unlinkSync(path.join(r.dir, "reviews", "order", "meta.json"));
  assert.deepEqual(r.start().shelf.load("order")?.origins, [PORT_ORIGIN]);
});

test("served by the server: stamped, and only its old page-server origins dropped, in one write", (t) => {
  const r = rig(t);
  const { changes } = r.start();
  changes.create({ id: "served", origins: [PORT_ORIGIN, "http://localhost:40002", "null", "https://localhost:4443", "http://localhost:3000"] });
  const writes = writesTo(t);
  const review = changes.stampServedByHelper("served", "2026-10-11T12:00:00.000Z");
  assert.equal(review.served_at, "2026-10-11T12:00:00.000Z");
  assert.deepEqual(review.origins, ["null", "https://localhost:4443"]);
  assert.equal(writes("meta.json"), 1);
  assert.equal(writes("events.jsonl"), 1);
  assert.equal(changes.stampServed("served").served_at, AT);
  assert.throws(() => changes.stampServed("none"), /stampServed: no review named "none"/);
});

test("one write of three origins and a path is one meta.json, one append and one service.json", (t) => {
  const r = rig(t);
  r.start().changes.create({ id: "r1", target_path: "/x/a.html" });
  const process = r.start(true);
  const writes = writesTo(t);
  process.changes.write("r1", {
    ...NOTHING,
    origins: ["http://127.0.0.1:1", "http://127.0.0.1:2", "http://127.0.0.1:3"],
    paths: { target_path: "/x/b.html" },
    only: true
  });
  process.settle();
  assert.equal(writes("meta.json"), 1);
  assert.equal(writes("events.jsonl"), 1);
  assert.equal(writes("service.json"), 1);
});

test("a write does adoption, origins, paths, --only and the source hint, in that order of events", (t) => {
  const r = rig(t);
  const { changes } = r.start();
  changes.create({ id: "r1" });
  const review = changes.write("r1", {
    adopt: "s1",
    origins: ["null"],
    paths: { source_path: "/x/a.md" },
    only: true,
    source: { hint: "template.erb", page: "index.html" }
  });
  assert.equal(review.agent_session_id, "s1");
  assert.equal(review.source_path, "/x/a.md");
  assert.deepEqual(review.source_paths, ["/x/a.md"]);
  assert.equal(review.only_recorded_pages, true);
  assert.deepEqual(kinds(r, "r1"), ["review.created", "review.adopted", "origin.registered", "page.visited"]);
  const visited = r.events("r1").at(-1);
  assert.equal(visited?.["source_hint"], "template.erb");
  assert.equal(visited["page_path"], "index.html");
  assert.equal(visited["page_seq"], 1);
});

test("paths: every page and source is kept; the first source stands unless that file is gone and this is its pair", (t) => {
  const r = rig(t);
  const { changes } = r.start();
  changes.create({ id: "r1", source_path: "/x/first.md" });
  const review = changes.recordPaths("r1", { source_path: "/x/second.md" });
  assert.equal(review?.source_path, "/x/first.md");
  assert.deepEqual(review.source_paths, ["/x/first.md", "/x/second.md"]);
  assert.equal(changes.recordPaths("none", { target_path: "/x" }), null);
  assert.equal(changes.settleFirstSource("r1"), false);
  assert.equal(changes.isolate("none"), false);
  const writes = writesTo(t);
  changes.recordPaths("r1", { source_path: "/x/second.md", target_path: null });
  assert.equal(writes("meta.json"), 0);
});

test("ended: one event each time, the window forgotten, and the review goes on", (t) => {
  const r = rig(t);
  const process = r.start();
  process.changes.create({ id: "r1" });
  const writes = writesTo(t);
  assert.deepEqual(process.changes.end("r1"), { ended_at: AT });
  process.changes.end("r1");
  assert.deepEqual(kinds(r, "r1"), ["review.created", "review.archived", "review.archived"]);
  assert.deepEqual(process.ended, ["r1", "r1"]);
  assert.equal(writes("meta.json"), 0);
  assert.throws(() => process.changes.end("none"), /endReview: no review named "none"/);
});

test("retired: ended first, then marked; a second time changes nothing", (t) => {
  const r = rig(t);
  const process = r.start();
  process.changes.create({ id: "r1" });
  assert.equal(process.changes.retire("r1", "2026-01-01T00:00:00.000Z").retired_at, "2026-01-01T00:00:00.000Z");
  assert.equal(process.changes.retire("r1").retired_at, "2026-01-01T00:00:00.000Z");
  assert.deepEqual(kinds(r, "r1"), ["review.created", "review.archived"]);
  assert.deepEqual(process.ended, ["r1"]);
  assert.throws(() => process.changes.retire("none"), /retire: no review named "none"/);
});

interface Act {
  readonly name: string;
  readonly events: boolean;
  readonly meta: boolean;
  run(changes: ReviewChanges): unknown;
}

const ACTS: readonly Act[] = [
  { name: "registerOrigin", events: true, meta: true, run: (c) => c.registerOrigin("r1", "http://127.0.0.1:2") },
  { name: "removeOrigin", events: true, meta: true, run: (c) => c.removeOrigin("r1", PORT_ORIGIN) },
  { name: "adopt", events: true, meta: true, run: (c) => c.adopt("r1", "s1") },
  { name: "recordPaths", events: false, meta: true, run: (c) => c.recordPaths("r1", { target_path: "/x/b.html" }) },
  { name: "isolate", events: false, meta: true, run: (c) => c.isolate("r1") },
  { name: "stampServed", events: false, meta: true, run: (c) => c.stampServed("r1") },
  { name: "stampServedByHelper", events: true, meta: true, run: (c) => c.stampServedByHelper("r1") },
  { name: "retire", events: true, meta: true, run: (c) => c.retire("r1") },
  { name: "end", events: true, meta: false, run: (c) => c.end("r1") },
  { name: "write", events: true, meta: true, run: (c) => c.write("r1", { ...NOTHING, origins: ["http://127.0.0.1:2"] }) },
  { name: "create for a held id", events: true, meta: true, run: (c) => c.create({ id: "r1", origins: ["http://127.0.0.1:2"] }) }
];

function shape(review: unknown): unknown {
  return JSON.parse(JSON.stringify(review));
}

for (const act of ACTS) {
  for (const [part, applies] of [["events.jsonl", act.events], ["meta.json", act.meta]] as const) {
    if (!applies) continue;
    test("D8, " + act.name + ": the disk full at " + part + " holds nothing new, and the same request does it", (t) => {
      const r = rig(t);
      r.start().changes.create({ id: "r1", origins: [PORT_ORIGIN] });
      const process = r.start(true);
      const before = shape(process.shelf.get("r1"));
      const restore = full(t, part);
      assert.throws(() => act.run(process.changes), /ENOSPC/);
      assert.deepEqual(shape(process.shelf.get("r1")), before);
      restore();
      act.run(process.changes);
      process.settle();
      const after = r.start().shelf.load("r1");
      assert.deepEqual(shape(after), shape(r.start(true).shelf.get("r1")));
      assert.deepEqual(shape(process.shelf.get("r1")), shape(after), "the next process reads what this one holds");
      if (act.meta) assert.notDeepEqual(shape(after), before);
    });
  }

  test("D8, " + act.name + ": service.json that cannot be written fails nothing", (t) => {
    const r = rig(t);
    r.start().changes.create({ id: "r1", origins: [PORT_ORIGIN] });
    const process = r.start(true);
    full(t, "service.json");
    act.run(process.changes);
    process.settle();
  });
}

for (const part of ["events.jsonl", "meta.json"]) {
  test("a review whose making stopped at " + part + " is made by the same request, and never a second token over one", (t) => {
    const r = rig(t);
    const process = r.start(true);
    const restore = full(t, part);
    assert.throws(() => process.changes.create({ id: "r1", origins: ["null"] }), /ENOSPC/);
    assert.equal(process.shelf.get("r1"), null);
    restore();
    const logged = fs.existsSync(path.join(r.dir, "reviews", "r1", "events.jsonl")) ? r.events("r1")[0]?.["token"] : undefined;
    const made = process.changes.create({ id: "r1", origins: ["null"] });
    if (logged !== undefined) assert.equal(made.token, logged);
    assert.equal(r.meta("r1")["token"], made.token);
    assert.deepEqual(made.origins, ["null"]);
  });
}

test("a log with a half line and nothing else does not stop a review being made", (t) => {
  const r = rig(t);
  const folder = path.join(r.dir, "reviews", "r1");
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(folder, "events.jsonl"), "{\"event\":\"review.cre");
  assert.match(r.start().changes.create({ id: "r1" }).token, /^[0-9a-f]{64}$/);
});

test("D11: an id whose meta.json or log cannot be used is refused, and nothing is written", (t) => {
  const r = rig(t);
  r.start().changes.create({ id: "r1" });
  const meta = path.join(r.dir, "reviews", "r1", "meta.json");
  const events = path.join(r.dir, "reviews", "r1", "events.jsonl");
  const refused = /^review r1 is on disk and could not be read \(.+\)\. Nothing was changed\. Run the command again$/;

  fs.writeFileSync(meta, "{ half");
  fs.writeFileSync(events, "no event at all\n");
  r.lines.length = 0;
  assert.throws(() => r.start().changes.create({ id: "r1" }), { message: refused });
  assert.equal(r.lines.filter((line) => line.includes("could not be recovered")).length, 1, "said once");
  assert.equal(fs.readFileSync(meta, "utf8"), "{ half");

  fs.unlinkSync(meta);
  assert.throws(() => r.start().changes.create({ id: "r1" }), { message: refused });
  assert.equal(fs.existsSync(meta), false);
  assert.equal(fs.readFileSync(events, "utf8"), "no event at all\n");
});

test("no log line and no error holds a token", (t) => {
  const r = rig(t);
  const { changes } = r.start();
  const made = changes.create({ id: "r1", origins: [PORT_ORIGIN] });
  const errors: string[] = [];
  changes.create({ id: "r1", origins: ["null"] });
  changes.adopt("r1", "s1");
  changes.removeOrigin("r1", PORT_ORIGIN);
  changes.isolate("r1");
  changes.stampServedByHelper("r1");
  changes.end("r1");
  changes.retire("r1");
  try {
    changes.create({ id: "r1", agent_session_id: "s2" });
  } catch (error) {
    errors.push(String(error));
  }
  fs.writeFileSync(path.join(r.dir, "reviews", "r1", "meta.json"), "{ \"token\": \"" + made.token);
  r.start(true);
  assert.equal(errors.length, 1);
  assert.ok(r.lines.length > 6);
  for (const line of [...r.lines, ...errors]) assert.equal(line.includes(made.token), false, line);
});

test("a caller that hands in null for the session names none", (t) => {
  const r = rig(t);
  const { changes } = r.start();
  changes.create({ id: "r1", agent_session_id: "s1" });
  const fromJavaScript: unknown = { id: "r1", agent_session_id: null, adopt: true };
  assert.ok(typeof fromJavaScript === "object" && fromJavaScript !== null);
  assert.equal(changes.create(fromJavaScript).agent_session_id, "s1");
});

test("the first source given again writes nothing, and an empty one is no source", (t) => {
  const r = rig(t);
  const { changes } = r.start();
  changes.create({ id: "r1", source_path: "/x/first.md" });
  changes.create({ id: "r2", source_path: "" });
  const writes = writesTo(t);
  changes.recordPaths("r1", { source_path: "/x/first.md" });
  assert.equal(writes("meta.json"), 0);
  const review = changes.recordPaths("r2", { source_path: "/x/first.md" });
  assert.equal(review?.source_path, "/x/first.md");
  assert.deepEqual(review.source_paths, ["/x/first.md"]);
});

test("an origin that is no text is named as text in the refusal", (t) => {
  const r = rig(t);
  const { changes } = r.start();
  changes.create({ id: "r1" });
  assert.throws(() => {
    Reflect.apply(changes.removeOrigin.bind(changes), null, ["r1", null]);
  }, { message: "removeOrigin: only a loopback http origin is ever removed, not \"null\"" });
});
