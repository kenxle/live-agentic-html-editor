/*
 * read-when: Changing what the helper does when its log, or a review's meta.json, cannot be written or read, or when one of these tests fails.
 */

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const logModule = require("../../src/service/log.js");
const protocol = require("../../src/shared/protocol.js");
const reviewsModule = require("../../src/service/reviews.js");
const stateDir = require("../../src/service/state_dir.js");
const { startService } = require("../helpers/service.js");

const REVIEW = "r-disk";
const ORIGIN = "http://127.0.0.1:3000";
const DAMAGED = "meta.json.damaged";

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-disk-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function registry(dir) {
  return reviewsModule.createReviews({ dir, log: logModule.createEventLog({ dir }) });
}

/** A review with everything its log does not know: pages, a source and --only. */
function reviewed(t) {
  const dir = tempDir(t);
  const made = registry(dir).create({
    id: REVIEW,
    origins: [ORIGIN],
    target_path: path.join(dir, "page.html"),
    source_path: path.join(dir, "page.md"),
    only_recorded_pages: true
  });
  const meta = stateDir.metaPath(dir, REVIEW);
  return { dir, token: made.token, meta, bytes: fs.readFileSync(meta, "utf8") };
}

/** Every read of `file` fails with `code`, until the answer is called. */
function unreadable(t, file, code) {
  const read = fs.readFileSync;
  fs.readFileSync = function (target, ...rest) {
    if (String(target) === file) throw Object.assign(new Error(code + ": not now"), { code });
    return read.call(this, target, ...rest);
  };
  const restore = () => { fs.readFileSync = read; };
  t.after(restore);
  return restore;
}

function start(t, dir) {
  const errors = [];
  t.mock.method(console, "error", (...args) => errors.push(args.join(" ")));
  const reviews = registry(dir);
  reviews.loadFromDisk();
  return { reviews, errors };
}

test("a helper whose log cannot be written still answers, a refused second window included", async (t) => {
  const service = await startService({ args: ["--port", "0"], reviews: [REVIEW], allowedOrigins: [ORIGIN] });
  t.after(() => service.stop());
  const helperLog = path.join(service.stateDir, "helper.log");
  fs.renameSync(helperLog, helperLog + ".before");
  fs.mkdirSync(helperLog);

  const claim = (windowId) => fetch(service.url + protocol.route("window.claim").path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: ORIGIN,
      [protocol.HEADER.CLIENT]: "layer",
      [protocol.HEADER.TOKEN]: service.tokenFor(REVIEW)
    },
    body: JSON.stringify({ review: REVIEW, window_id: windowId })
  });
  assert.equal((await claim("first")).status, 200);
  assert.equal((await claim("second")).status, 409);
  assert.equal((await claim("third")).status, 409);
  assert.equal((await fetch(service.url + protocol.route("health").path)).status, 200);
  assert.equal(service.alive(), true);
});

for (const code of ["EMFILE", "EACCES", "EIO"]) {
  test("a meta.json that cannot be read at the start (" + code + ") is left as it is, and read again when asked for", (t) => {
    const { dir, token, meta, bytes } = reviewed(t);
    const restore = unreadable(t, meta, code);
    const { reviews, errors } = start(t, dir);
    assert.equal(reviews.get(REVIEW), null);
    assert.equal(errors.filter((line) => line.includes("STARTUP ERROR") && line.includes(REVIEW)).length, 1);
    restore();

    assert.equal(fs.readFileSync(meta, "utf8"), bytes, "nothing was written over it");
    const learned = reviews.ensureKnown(REVIEW);
    assert.equal(learned.token, token);
    assert.deepEqual(learned.target_paths, [path.join(dir, "page.html")]);
    assert.equal(learned.source_path, path.join(dir, "page.md"));
    assert.equal(learned.only_recorded_pages, true);
  });
}

test("no new token is made over a review that could not be read", (t) => {
  const { dir, token, meta, bytes } = reviewed(t);
  const restore = unreadable(t, meta, "EMFILE");
  const { reviews } = start(t, dir);
  assert.throws(() => reviews.create({ id: REVIEW, origins: [ORIGIN] }), /r-disk is on disk and could not be read.*Run the command again/);
  restore();
  assert.equal(fs.readFileSync(meta, "utf8"), bytes);
  const again = reviews.create({ id: REVIEW, origins: [ORIGIN] });
  assert.equal(again.token, token);
  assert.equal(again.only_recorded_pages, true);
});

test("no new token is made over a review whose log could not be read either", (t) => {
  const { dir, token, meta } = reviewed(t);
  fs.writeFileSync(meta, "{ half");
  const open = fs.openSync;
  t.mock.method(fs, "openSync", function (target, ...rest) {
    if (String(target).endsWith("events.jsonl")) throw Object.assign(new Error("EMFILE: not now"), { code: "EMFILE" });
    return open.call(this, target, ...rest);
  });
  const restore = unreadable(t, stateDir.eventsPath(dir, REVIEW), "EMFILE");
  const { reviews } = start(t, dir);
  assert.throws(() => reviews.create({ id: REVIEW }), /could not be read/);
  restore();
  fs.openSync.mock.restore();
  assert.equal(reviews.create({ id: REVIEW }).token, token);
});

test("a damaged meta.json is made again from the log, and its bytes are kept beside it", (t) => {
  const { dir, token, meta, bytes } = reviewed(t);
  const half = bytes.slice(0, bytes.length / 2);
  fs.writeFileSync(meta, half);
  const { reviews } = start(t, dir);
  assert.equal(reviews.get(REVIEW).token, token);
  assert.equal(fs.readFileSync(path.join(path.dirname(meta), DAMAGED), "utf8"), half);
  assert.equal(JSON.parse(fs.readFileSync(meta, "utf8")).token, token);
});

test("a damaged meta.json that cannot be copied is not written over", (t) => {
  const { dir, token, meta } = reviewed(t);
  fs.writeFileSync(meta, "{ half");
  fs.mkdirSync(path.join(path.dirname(meta), DAMAGED));
  const { reviews, errors } = start(t, dir);
  assert.equal(reviews.get(REVIEW).token, token, "the review still answers");
  assert.equal(fs.readFileSync(meta, "utf8"), "{ half");
  assert.ok(errors.some((line) => line.includes("could not be rewritten")));
});
