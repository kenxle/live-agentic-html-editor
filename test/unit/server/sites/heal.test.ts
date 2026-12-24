/*
 * read-when: Changing src/server/sites/heal.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { scriptTag } from "../../../../src/contract/script-tag.ts";
import { isSafeId } from "../../../../src/contract/safe-id.ts";
import type { SafeId } from "../../../../src/contract/safe-id.ts";
import { createHealer, fileMtimeIso, isStaticPage, STABLE_MS } from "../../../../src/server/sites/heal.ts";
import type { HealablePage, Healer } from "../../../../src/server/sites/heal.ts";

const HELPER = "http://127.0.0.1:7817";
const PAGE = "<!doctype html>\n<html>\n<body>\n<p>words</p>\n</body>\n</html>\n";
const BUNDLE_TEXT = "// the built layer\n";

function safe(id: string): SafeId {
  assert.ok(isSafeId(id));
  return id;
}

function canStillRead(file: string): boolean {
  try {
    fs.readFileSync(file);
    return true;
  } catch {
    return false;
  }
}

interface Rig {
  readonly dir: string;
  readonly file: string;
  readonly bundle: string;
  readonly healer: Healer;
  readonly lines: string[];
  readonly page: (extra?: Partial<HealablePage>) => HealablePage;
  readonly write: (contents: string) => string;
  readonly tick: (ms: number) => void;
  readonly settle: (extra?: Partial<HealablePage>) => string | null;
  readonly now: () => number;
}

function rig(t: TestContext, name = "page.html"): Rig {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-heal-"));
  t.after(() => {
    fs.chmodSync(dir, 0o700);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const file = path.join(dir, name);
  const bundle = path.join(dir, "built", "lahe-layer.js");
  fs.mkdirSync(path.dirname(bundle));
  fs.writeFileSync(bundle, BUNDLE_TEXT);
  let clock = 1_000_000;
  let version = 0;
  const lines: string[] = [];
  const healer = createHealer({
    log: {
      serverLog: (line) => {
        lines.push(line);
      }
    },
    bundle,
    now: () => clock
  });
  const page = (extra: Partial<HealablePage> = {}): HealablePage => ({
    path: file,
    review: safe("r1"),
    token: "tok",
    serverOrigin: HELPER,
    servedBy: () => false,
    ...extra
  });
  const write = (contents: string): string => {
    version += 1;
    fs.writeFileSync(file, contents);
    const at = new Date(Date.UTC(2026, 0, 1, 0, 0, version));
    fs.utimesSync(file, at, at);
    return at.toISOString();
  };
  const tick = (ms: number): void => {
    clock += ms;
  };
  const settle = (extra: Partial<HealablePage> = {}): string | null => {
    healer.consider(page(extra));
    tick(STABLE_MS);
    return healer.consider(page(extra));
  };
  return { dir, file, bundle, healer, lines, page, write, tick, settle, now: () => clock };
}

function read(file: string): string {
  return fs.readFileSync(file, "utf8");
}

test("a static page is a .html or .htm file, in any letter case", () => {
  for (const file of ["a.html", "a.htm", "/x/page.HTML", "a.HtM"]) assert.equal(isStaticPage(file), true, file);
  for (const file of ["page.md", "page", "/a/folder", "page.html.bak"]) assert.equal(isStaticPage(file), false, file);
});

test("only a regular file has a modification time", (t) => {
  const r = rig(t);
  const iso = r.write(PAGE);
  assert.equal(fileMtimeIso(r.file), iso);
  assert.equal(fileMtimeIso(r.dir), null);
  assert.equal(fileMtimeIso(path.join(r.dir, "absent")), null);
});

test("a page that is missing or is a folder answers null and nothing is created", (t) => {
  const r = rig(t);
  assert.equal(r.settle(), null);
  assert.equal(fs.existsSync(r.file), false);
  assert.equal(r.settle({ path: r.dir }), null);
});

test("a file that is not a static page is stat only", (t) => {
  const r = rig(t, "notes.md");
  const iso = r.write("# words\n");
  assert.equal(r.settle(), iso);
  assert.equal(r.settle(), iso);
  assert.equal(read(r.file), "# words\n");
});

test("a new version is left alone until it has stood still for half a second", (t) => {
  const r = rig(t);
  const first = r.write(PAGE);
  let served = 0;
  const page = r.page({
    servedBy: () => {
      served += 1;
      return false;
    }
  });
  assert.equal(STABLE_MS, 500);
  assert.equal(r.healer.consider(page), first);
  r.tick(499);
  assert.equal(r.healer.consider(page), first);
  assert.equal(read(r.file), PAGE);
  r.tick(5000);
  const second = r.write(PAGE + "<!-- more -->\n");
  assert.equal(r.healer.consider(page), second, "a different mtime is a new first sighting");
  r.tick(499);
  assert.equal(r.healer.consider(page), second);
  assert.equal(served, 0, "not asked before it is stable");
  r.tick(1);
  assert.notEqual(r.healer.consider(page), second);
});

test("a stable page with no script line gets one, every other byte kept", (t) => {
  const r = rig(t);
  const before = r.write(PAGE);
  const after = r.settle();
  const tag = scriptTag({
    src: HELPER + "/lahe-layer.js",
    review: safe("r1"),
    token: "tok",
    helper: HELPER,
    fallback: "lahe-layer.js"
  });
  assert.equal(read(r.file), PAGE.replace("</body>", tag + "\n</body>"));
  assert.ok(!read(r.file).includes("data-lahe-document"));
  assert.equal(read(path.join(r.dir, "lahe-layer.js")), BUNDLE_TEXT);
  assert.equal(after, fs.statSync(r.file).mtime.toISOString());
  assert.notEqual(after, before);
  assert.deepEqual(r.lines, [
    "review r1: a rebuild stripped the script line out of " + r.file + ", so it was put back just before </body>"
  ]);
  assert.equal(r.healer.lastHealAt("r1"), new Date(r.now()).toISOString());
  assert.equal(r.healer.lastHealAt("r2"), null);
  assert.deepEqual(fs.readdirSync(r.dir).sort(), ["built", "lahe-layer.js", "page.html"]);
});

test("one heal is one mtime bump: the healed file is not read or written again", (t) => {
  const r = rig(t);
  r.write(PAGE);
  const healed = r.settle();
  const spy = t.mock.method(fs, "readFileSync");
  assert.equal(r.settle(), healed);
  assert.equal(r.settle(), healed);
  assert.equal(spy.mock.callCount(), 0);
  assert.equal(r.lines.length, 1);
});

test("the temp file is beside the page and named for it, and is gone whether the rename works or not", (t) => {
  const r = rig(t);
  const before = r.write(PAGE);
  const renames: string[] = [];
  t.mock.method(fs, "renameSync", (from: string) => {
    renames.push(from);
    throw new Error("no room");
  });
  assert.equal(r.settle(), before);
  assert.equal(renames.length, 1);
  assert.equal(path.dirname(renames[0] ?? ""), r.dir);
  assert.match(path.basename(renames[0] ?? ""), /^\.page\.html\.lahe-[0-9a-f]{12}$/);
  assert.deepEqual(fs.readdirSync(r.dir).sort(), ["built", "page.html"]);
  assert.equal(read(r.file), PAGE);
  assert.deepEqual(r.lines, ["review r1: could not put the script line back into " + r.file + " (no room)"]);
  assert.equal(r.settle(), before);
  assert.equal(renames.length, 1, "not tried again until the file changes");
  assert.equal(r.healer.lastHealAt("r1"), null);
  r.write(PAGE);
  r.settle();
  assert.equal(renames.length, 2);
});

test("a served page is never written, and is not asked about again until it changes", (t) => {
  const r = rig(t);
  const iso = r.write(PAGE);
  let asked = 0;
  const servedBy = (): boolean => {
    asked += 1;
    return true;
  };
  assert.equal(r.settle({ servedBy }), iso);
  assert.equal(r.settle({ servedBy }), iso);
  assert.equal(asked, 1);
  assert.equal(read(r.file), PAGE);
  r.write(PAGE);
  r.settle({ servedBy });
  assert.equal(asked, 2);
});

test("a page carrying this review's line is looked at once", (t) => {
  const r = rig(t);
  const iso = r.write('<script src="x" data-lahe-review="r1"></script>\n');
  assert.equal(r.settle(), iso);
  const spy = t.mock.method(fs, "readFileSync");
  assert.equal(r.settle(), iso);
  assert.equal(spy.mock.callCount(), 0);
  assert.deepEqual(r.lines, []);
});

test("a page carrying another review's line is left alone and said once", (t) => {
  const r = rig(t);
  const text = '<script src="x" data-lahe-review="other"></script>\n';
  const iso = r.write(text);
  assert.equal(r.settle(), iso);
  assert.equal(r.settle(), iso);
  assert.equal(read(r.file), text);
  assert.deepEqual(r.lines, [
    "review r1: not healing " + r.file + ", it carries review other now, so it was re-attached somewhere else on purpose"
  ]);
});

test("a fallback copy that cannot be refreshed leaves the line in, and says so", (t) => {
  const r = rig(t);
  r.write(PAGE);
  fs.renameSync(r.bundle, r.bundle + ".away");
  r.settle();
  assert.match(read(r.file), /data-lahe-review="r1"/);
  assert.equal(r.lines.length, 2);
  assert.ok(
    r.lines[0]?.startsWith(
      "review r1: the script line is back in " + r.file + " but the fallback copy beside it was not refreshed ("
    )
  );
  assert.ok(r.lines[1]?.startsWith("review r1: a rebuild stripped the script line out of "));
});

test("a page that cannot be read once stable is tried again on the next call", (t) => {
  const r = rig(t);
  const iso = r.write(PAGE);
  fs.chmodSync(r.file, 0o000);
  if (canStillRead(r.file)) {
    t.skip("this user can read a file with no read permission, as root can");
    return;
  }
  assert.equal(r.settle(), iso);
  assert.deepEqual(r.lines, []);
  fs.chmodSync(r.file, 0o600);
  r.healer.consider(r.page());
  assert.match(read(r.file), /data-lahe-review="r1"/);
});

test("an empty file is a page still being written, however long it stays empty", (t) => {
  const r = rig(t);
  const iso = r.write("");
  assert.equal(r.settle(), null);
  r.tick(60000);
  assert.equal(r.healer.consider(r.page()), null);
  assert.equal(read(r.file), "");
  assert.equal(fileMtimeIso(r.file), iso);
  const full = r.write(PAGE);
  assert.equal(r.healer.consider(r.page()), full, "a first sighting");
  assert.equal(read(r.file), PAGE);
  r.tick(STABLE_MS);
  r.healer.consider(r.page());
  assert.match(read(r.file), /data-lahe-review="r1"/);
  assert.equal(r.lines.length, 1);
});

test("a file written again while it was being looked at is not replaced", (t) => {
  const r = rig(t);
  r.write(PAGE);
  let later: string | null = null;
  const servedBy = (): boolean => {
    later = r.write(PAGE + "<!-- the build went on -->\n");
    return false;
  };
  r.healer.consider(r.page({ servedBy }));
  r.tick(STABLE_MS);
  const answered = r.healer.consider(r.page({ servedBy }));
  assert.equal(answered, later);
  assert.equal(read(r.file), PAGE + "<!-- the build went on -->\n");
  assert.deepEqual(r.lines, []);
  assert.equal(r.healer.consider(r.page()), later, "that version was first seen just now");
  assert.equal(read(r.file), PAGE + "<!-- the build went on -->\n");
  r.tick(STABLE_MS);
  r.healer.consider(r.page());
  assert.match(read(r.file), /data-lahe-review="r1"/);
});

test("two healers never share what they have seen", (t) => {
  const r = rig(t);
  r.write(PAGE);
  r.settle();
  const other = createHealer({
    log: { serverLog: () => undefined },
    bundle: r.bundle
  });
  assert.equal(other.lastHealAt("r1"), null);
});
