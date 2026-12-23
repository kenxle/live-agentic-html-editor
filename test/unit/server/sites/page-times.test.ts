/*
 * read-when: Changing src/server/sites/page-times.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { DEFAULT_HELPER_ORIGIN } from "../../../../src/contract/helper-address.ts";
import { route } from "../../../../src/contract/routes.ts";
import { isSafeId } from "../../../../src/contract/safe-id.ts";
import type { SafeId } from "../../../../src/contract/safe-id.ts";
import { scriptTag } from "../../../../src/contract/script-tag.ts";
import { createPageTimes, pageUnderFolder, targetForPage } from "../../../../src/server/sites/page-times.ts";
import { reviewAlreadyInFile } from "../../../../src/server/sites/script-line.ts";
import { reviewOf } from "../../../../src/server/store/review-record.ts";
import type { Review } from "../../../../src/server/store/review-record.ts";

const BUNDLE = path.join(import.meta.dirname, "..", "..", "..", "..", "dist", "lahe-layer.js");
const BUILT = "<html>\n  <body>\n    <h1>rebuilt</h1>\n  </body>\n</html>\n";
const LINE = '<script data-lahe-review="r1"></script>';

function safe(id: string): SafeId {
  assert.ok(isSafeId(id));
  return id;
}

interface Rig {
  readonly dir: string;
  readonly lines: string[];
  readonly clock: { at: number };
  readonly times: ReturnType<typeof createPageTimes>;
  file(name: string, text: string): string;
  review(...targets: string[]): Review;
}

function rig(t: TestContext): Rig {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-times-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const lines: string[] = [];
  const clock = { at: 10000 };
  const times = createPageTimes({
    dir,
    log: { helperLog: (line) => lines.push(line) },
    bundle: BUNDLE,
    now: () => clock.at,
    helperOrigin: () => DEFAULT_HELPER_ORIGIN
  });
  return {
    dir,
    lines,
    clock,
    times,
    file(name, text) {
      const file = path.join(dir, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
      return file;
    },
    review: (...targets) =>
      reviewOf(safe("r1"), { id: "r1", token: "tok-r1", target_path: targets.at(-1), target_paths: targets })
  };
}

function iso(file: string): string {
  return fs.statSync(file).mtime.toISOString();
}

function later(file: string, text: string): void {
  fs.writeFileSync(file, text);
  const at = new Date(Date.now() + 5000);
  fs.utimesSync(file, at, at);
}

test("a rebuild moves the time, and within 500 ms the last answer is given again", (t) => {
  const r = rig(t);
  const page = r.file("page.html", "<h1>one</h1>" + LINE);
  const review = r.review(page);
  const before = r.times.timeFor(review, null, null);
  assert.equal(before, iso(page));
  later(page, "<h1>two</h1>" + LINE);
  r.clock.at += 499;
  assert.equal(r.times.timeFor(review, null, null), before);
  r.clock.at += 1;
  assert.equal(r.times.timeFor(review, null, null), iso(page));
});

test("two pages stay recorded, but each reports only its own time", (t) => {
  const r = rig(t);
  const one = r.file("one.html", "<h1>one</h1>" + LINE);
  const two = r.file("two.html", "<h1>two</h1>" + LINE);
  const review = r.review(one, two);
  const oneBefore = r.times.timeFor(review, null, "/one.html");
  const twoBefore = r.times.timeFor(review, null, "/two.html");
  later(one, "<h1>one, rebuilt</h1>" + LINE);
  r.clock.at += 1000;
  assert.notEqual(r.times.timeFor(review, null, "/one.html"), oneBefore);
  assert.equal(r.times.timeFor(review, null, "/one.html"), iso(one));
  assert.equal(r.times.timeFor(review, null, "/two.html"), twoBefore);
  assert.equal(r.times.timeFor(review, null, null), null, "no page identity, several pages: say nothing");
});

test("the --source template never becomes a reload target", (t) => {
  const r = rig(t);
  const built = r.file("page.html", "<h1>built</h1>\n" + LINE + "\n");
  const template = r.file("page.template.html", "<h1>{{ title }}</h1>");
  const review = reviewOf(safe("r1"), { id: "r1", token: "t", target_path: built, target_paths: [built], source_path: template });
  const before = r.times.timeFor(review, null, null);
  later(template, "<h1>{{ name }}</h1>");
  r.clock.at += 1000;
  assert.equal(r.times.timeFor(review, null, null), before);
});

test("a directory target with no page, a missing file and a review with no path report null", (t) => {
  const r = rig(t);
  fs.mkdirSync(path.join(r.dir, "project"));
  assert.equal(r.times.timeFor(r.review(path.join(r.dir, "project")), null, null), null);
  assert.equal(r.times.timeFor(r.review(path.join(r.dir, "never-written.html")), null, null), null);
  assert.equal(r.times.timeFor(reviewOf(safe("r2"), { id: "r2", token: "t" }), null, null), null);
});

test("a folder review reports the time of the page that is asking, not the folder's", (t) => {
  const r = rig(t);
  const index = r.file("site/index.html", "<h1>home</h1>");
  const plan = r.file("site/plan.html", "<h1>the plan</h1>");
  const review = r.review(path.join(r.dir, "site"));
  const poll = (page: string | null) => r.times.timeFor(review, null, page);
  assert.equal(poll("/plan.html"), iso(plan));
  assert.equal(poll("/index.html"), iso(index));
  const before = poll("/index.html");
  later(plan, "<h1>the plan, rewritten</h1>");
  r.clock.at += 1000;
  assert.equal(poll("/plan.html"), iso(plan));
  assert.equal(poll("/index.html"), before);
});

test("a folder review answers for the index at its own URL, and for nothing outside it", (t) => {
  const r = rig(t);
  const index = r.file("site/index.html", "<h1>home</h1>");
  r.file("outside.html", "<h1>not part of the review</h1>");
  const review = r.review(path.join(r.dir, "site"));
  const poll = (page: string | null) => {
    r.clock.at += 1000;
    return r.times.timeFor(review, null, page);
  };
  assert.equal(poll("/"), iso(index));
  assert.equal(poll("/../outside.html"), null);
  assert.equal(poll("/%2e%2e/outside.html"), null);
  assert.equal(poll("/missing.html"), null);
  assert.equal(poll(null), null);
});

test("a folder review never writes a script line into one of its pages", (t) => {
  const r = rig(t);
  r.file("site/index.html", "<h1>home</h1>");
  const plan = r.file("site/plan.html", "<h1>the plan</h1>");
  const review = r.review(path.join(r.dir, "site"));
  for (let i = 0; i < 3; i += 1) {
    r.times.timeFor(review, null, "/plan.html");
    r.clock.at += 2000;
  }
  assert.equal(fs.readFileSync(plan, "utf8").includes("data-lahe-review"), false);
  assert.deepEqual(fs.readdirSync(path.join(r.dir, "site")).sort(), ["index.html", "plan.html"]);
});

function pollTwice(r: Rig, review: Review): string | null {
  r.times.timeFor(review, null, null);
  r.clock.at += 2000;
  return r.times.timeFor(review, null, null);
}

test("a rebuild that dropped the line gets it back, and the heal is reported", (t) => {
  const r = rig(t);
  const page = r.file("page.html", BUILT);
  const review = r.review(page);
  assert.equal(r.times.lastHealAt("r1"), null);
  const mtime = pollTwice(r, review);
  const healed = fs.readFileSync(page, "utf8");
  assert.equal(reviewAlreadyInFile(healed), "r1");
  const expected = scriptTag({
    src: DEFAULT_HELPER_ORIGIN + route("library.get").path,
    review: safe("r1"),
    token: "tok-r1",
    helper: DEFAULT_HELPER_ORIGIN,
    fallback: "lahe-layer.js"
  });
  assert.ok(healed.includes(expected.split("\n")[0] ?? ""));
  assert.ok(healed.includes("<h1>rebuilt</h1>"));
  assert.ok(fs.existsSync(path.join(r.dir, "lahe-layer.js")));
  assert.equal(mtime, iso(page));
  assert.ok(r.lines.some((line) => line.includes("stripped the script line out")));
  assert.equal(r.times.lastHealAt("r1"), new Date(r.clock.at).toISOString());
});

test("a page carrying a different review's line is left alone and said out loud", (t) => {
  const r = rig(t);
  const other = '<html><body><script src="/x" data-lahe-review="r2" data-lahe-token="t2"></script></body></html>\n';
  const page = r.file("page.html", other);
  pollTwice(r, r.review(page));
  assert.equal(fs.readFileSync(page, "utf8"), other);
  assert.ok(r.lines.some((line) => line.includes("it carries review r2")));
});

test("a file still being written is left until its time stands still", (t) => {
  const r = rig(t);
  const page = r.file("page.html", BUILT);
  const review = r.review(page);
  const line = () => reviewAlreadyInFile(fs.readFileSync(page, "utf8"));
  r.times.timeFor(review, null, null);
  assert.equal(line(), null);
  later(page, BUILT + "<p>more</p>\n");
  r.clock.at += 2000;
  r.times.timeFor(review, null, null);
  assert.equal(line(), null);
  r.clock.at += 2000;
  r.times.timeFor(review, null, null);
  assert.equal(line(), "r1");
});

test("a file the build deleted is skipped, and never created", (t) => {
  const r = rig(t);
  const gone = path.join(r.dir, "gone.html");
  const page = r.file("page.html", BUILT);
  const review = r.review(page, gone);
  fs.unlinkSync(page);
  r.clock.at += 2000;
  assert.equal(r.times.timeFor(review, null, null), null);
  assert.equal(fs.existsSync(gone), false);
});

test("a dev-server review is untouched: its target is a directory", (t) => {
  const r = rig(t);
  const project = path.join(r.dir, "project");
  fs.mkdirSync(project);
  pollTwice(r, r.review(project));
  assert.deepEqual(fs.readdirSync(project), []);
  assert.equal(r.times.lastHealAt("r1"), null);
});

test("the server's own write does not set it off again: one heal", (t) => {
  const r = rig(t);
  const page = r.file("page.html", BUILT);
  const review = r.review(page);
  pollTwice(r, review);
  const after = fs.statSync(page).mtimeMs;
  const healedAt = r.times.lastHealAt("r1");
  for (let i = 0; i < 5; i += 1) {
    r.clock.at += 2000;
    r.times.timeFor(review, null, null);
  }
  assert.equal(fs.statSync(page).mtimeMs, after);
  assert.equal(r.times.lastHealAt("r1"), healedAt);
});

test("a page with no file of its own is never behind", (t) => {
  const r = rig(t);
  assert.equal(r.times.isBehind(r.review(r.file("page.html", BUILT)), null, "/page.html"), false);
});

test("which of several pages a path names: the one that fits, or none", () => {
  assert.equal(targetForPage(["/a/one.html"], null), "/a/one.html");
  assert.equal(targetForPage(["/a/one.html", "/a/two.html"], null), null);
  assert.equal(targetForPage(["/a/one.html", "/a/two.html"], "/two.html"), "/a/two.html");
  assert.equal(targetForPage(["/a/x/index.html", "/a/two.html"], "/x/"), "/a/x/index.html");
  assert.equal(targetForPage(["/a/x.html", "/b/x.html"], "/x.html"), null);
  assert.equal(targetForPage(["/a/one.html", "/a/t%o.html"], "/t%o.html"), "/a/t%o.html");
});

test("a page inside its folder only", (t) => {
  const r = rig(t);
  const page = r.file("site/a.html", "x");
  const folder = path.join(r.dir, "site");
  assert.equal(pageUnderFolder(folder, "/a.html"), page);
  assert.equal(pageUnderFolder(folder, "/"), path.join(folder, "index.html"));
  assert.equal(pageUnderFolder(folder, "/../a.html"), null);
  assert.equal(pageUnderFolder(folder, "/%"), null);
  assert.equal(pageUnderFolder(folder, null), null);
  assert.equal(pageUnderFolder(page, "/a.html"), null);
});
