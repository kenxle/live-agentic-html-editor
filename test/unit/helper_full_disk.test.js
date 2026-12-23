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
const serviceModule = require("../../src/service/index.js");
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

async function served(t) {
  const dir = tempDir(t);
  const helper = await serviceModule.serve({ port: 0, pagesPort: 0, stateDir: dir, sitesHome: dir, reviews: [REVIEW], origins: [ORIGIN], quiet: true });
  t.after(() => helper.close());
  const token = helper.reviews.configOf(REVIEW).reviews[REVIEW].token;
  const send = (route, body, review) => fetch(helper.url + protocol.route(route).path, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, [protocol.HEADER.CLIENT]: "layer", [protocol.HEADER.TOKEN]: token },
    body: JSON.stringify(Object.assign({ review: review || REVIEW }, body))
  });
  return { dir, helper, send };
}

const COMMENT = {
  event: "item.ready",
  event_id: "ev_full",
  item: "itm_full",
  rev: 1,
  record: { id: "itm_full", rev: 1, state: "ready", note: "kept" }
};

test("on a full disk every request is answered, the server lives, and a page can read the 500 with no path in it", async (t) => {
  const { dir, send } = await served(t);
  const full = () => { throw Object.assign(new Error("ENOSPC: no space left on device, write '" + dir + "'"), { code: "ENOSPC" }); };
  t.mock.method(console, "error", () => undefined);
  assert.equal((await send("window.claim", { window_id: "first" })).status, 200);
  t.mock.method(fs, "appendFileSync", full);
  t.mock.method(fs, "writeFileSync", full);

  assert.equal((await send("window.claim", { window_id: "second" })).status, 409);
  assert.equal((await send("window.release", { session_secret: "not it" })).status, 200);
  assert.equal((await send("events.append", { events: [] }, "r-nobody")).status, 404);

  const posted = await send("events.append", { events: [COMMENT] });
  assert.equal(posted.status, 500);
  assert.equal(posted.headers.get("access-control-allow-origin"), ORIGIN);
  const body = await posted.text();
  assert.equal(JSON.parse(body).error.code, "PROTO_SERVER_ERROR");
  assert.equal(JSON.parse(body).error.message, "Lahe could not do this just now.");
  assert.equal(JSON.parse(body).error.detail, "Lahe's log has the reason.");
  assert.equal(body.includes(dir), false, "no path");
  assert.equal(body.includes("ENOSPC"), false, "no error text");
  t.mock.restoreAll();

  const again = await (await send("events.append", { events: [COMMENT] })).json();
  assert.deepEqual(again.stored, ["ev_full"], "the post that was refused was never counted as taken");
});

test("a fault outside a handler can be read by the page that asked, and by no other", async (t) => {
  const { helper, send } = await served(t);
  t.mock.method(helper.reviews, "touch", () => { throw new Error("no such thing at /somewhere/secret"); });
  const answer = await send("events.append", { events: [] });
  assert.equal(answer.status, 500);
  assert.equal(answer.headers.get("access-control-allow-origin"), ORIGIN);
  const body = await answer.text();
  assert.equal(JSON.parse(body).error.code, "PROTO_SERVER_ERROR");
  assert.equal(body.includes("secret"), false);

  // The same fault before any check has passed, asked by a site nobody registered.
  t.mock.method(helper.reviews, "ensureKnown", () => { throw new Error("no such thing"); });
  const stranger = await fetch(helper.url + protocol.route("events.append").path + "?review=" + REVIEW, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://evil.example.com", [protocol.HEADER.CLIENT]: "layer" },
    body: "{}"
  });
  assert.equal(stranger.status, 500);
  assert.equal(stranger.headers.get("access-control-allow-origin"), null);
});
