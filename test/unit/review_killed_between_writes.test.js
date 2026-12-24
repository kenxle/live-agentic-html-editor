/*
 * read-when: Changing the order in which a change to a review is written, or when one of these tests fails.
 */

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

const protocol = Object.assign({}, require("../../src/contract/headers.ts"), require("../../src/contract/routes.ts"), require("../../src/contract/events.ts"));
const { pollUntil } = require("../helpers/poll.js");

const ENTRY = path.join(__dirname, "..", "..", "src", "server", "direct-start.ts");
const REVIEW = "r-killed";
const ORIGIN = "http://127.0.0.1:3000";
const SECOND = "http://127.0.0.1:3001";

/**
 * Loaded into the server: once the arm file names a write ("append events.jsonl"
 * or "rename meta.json"), the server kills itself right after that write.
 */
const KILLER = `
const fs = require("node:fs");
const path = require("node:path");
for (const [name, at, verb] of [["appendFileSync", 0, "append"], ["renameSync", 1, "rename"]]) {
  const real = fs[name];
  fs[name] = function (...args) {
    const done = real.apply(this, args);
    let armed = "";
    try { armed = fs.readFileSync(process.env.KILL_WHEN, "utf8"); } catch (error) { armed = ""; }
    if (armed === verb + " " + path.basename(String(args[at]))) process.kill(process.pid, "SIGKILL");
    return done;
  };
}
`;

function world(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-killed-"));
  const state = path.join(dir, "state");
  const arm = path.join(dir, "arm");
  const killer = path.join(dir, "killer.js");
  fs.writeFileSync(killer, KILLER);
  const children = [];
  t.after(async () => {
    for (const child of children) await stop(child);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function stop(child) {
    if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
    const gone = new Promise((resolve) => child.once("exit", resolve));
    child.kill("SIGKILL");
    return gone;
  }

  async function start(makeReview) {
    const child = spawn(process.execPath, ["--require", killer, ENTRY, "--port", "0"], {
      env: Object.assign({}, process.env, {
        LAHE_STATE_DIR: state,
        LAHE_REVIEWS: makeReview ? REVIEW : "",
        LAHE_ALLOWED_ORIGINS: makeReview ? ORIGIN : "",
        KILL_WHEN: arm
      }),
      stdio: ["ignore", "ignore", "ignore"]
    });
    children.push(child);
    const ready = await pollUntil(
      () => {
        if (child.signalCode !== null || child.exitCode !== null) return { dead: true };
        try {
          const parsed = JSON.parse(fs.readFileSync(path.join(state, "service.json"), "utf8"));
          return parsed.pid === child.pid ? parsed : null;
        } catch (error) {
          return null;
        }
      },
      { message: "the server to be ready, or to have killed itself" }
    );
    return { child, ready, url: "http://127.0.0.1:" + ready.port, stop: () => stop(child) };
  }

  const read = (name) => fs.readFileSync(path.join(state, "reviews", REVIEW, name), "utf8");
  const logged = () => read("events.jsonl").split("\n").filter(Boolean).map((line) => JSON.parse(line));
  return {
    state,
    start,
    arm: (write) => fs.writeFileSync(arm, write),
    disarm: () => fs.rmSync(arm, { force: true }),
    token: () => logged().find((event) => event.event === "review.created").token,
    meta: () => JSON.parse(read("meta.json")),
    helperLog: () => fs.readFileSync(path.join(state, "helper.log"), "utf8"),
    /** As though the server came back more than a minute later. */
    later: () => {
      const then = new Date(Date.now() - 120000);
      fs.utimesSync(path.join(state, "reviews", REVIEW, "events.jsonl"), then, then);
    }
  };
}

function send(server, token, route, body) {
  const { method, path: at } = protocol.route(route);
  return fetch(server.url + at + (method === "GET" ? "?review=" + REVIEW : ""), {
    method,
    headers: {
      "content-type": "application/json",
      origin: ORIGIN,
      [protocol.HEADER.CLIENT]: "layer",
      [protocol.HEADER.TOKEN]: token
    },
    body: body === undefined ? undefined : JSON.stringify(Object.assign({ review: REVIEW }, body))
  }).then(
    async (answer) => ({ status: answer.status, body: await answer.json() }),
    () => ({ status: 0, body: null })
  );
}

/** The armed write was reached: the server killed itself, and nobody here did. */
function killedItself(server) {
  return pollUntil(() => server.child.signalCode === "SIGKILL", { message: "the server to reach the armed write" });
}

const COMMENT = protocol.newEvent({
  event: protocol.EVENT.ITEM_READY,
  event_id: "ev_words",
  review: REVIEW,
  item: "itm_words",
  rev: 1,
  payload: { record: { id: "itm_words", kind: "comment", state: "ready", rev: 1, note: "keep these words", page_path: "/" } }
});

async function assertHeld(server, token) {
  const answer = await send(server, token, "review.read");
  assert.equal(answer.status, 200, "the review answers with its token");
  return answer.body.pages.flatMap((page) => page.items).map((item) => item.note);
}

for (const write of ["append events.jsonl", "rename meta.json", "rename service.json"]) {
  test("a server killed while making a review, after " + write + ", still has it and its token", async (t) => {
    const w = world(t);
    w.arm(write);
    await killedItself(await w.start(true));
    w.disarm();
    const token = w.token();
    w.later();
    const second = await w.start(false);
    await assertHeld(second, token);
    assert.equal(w.meta().token, token);
    assert.equal(w.helperLog().includes("recovered from its log after its meta.json is missing"), write === "append events.jsonl");
    await second.stop();
  });
}

test("started again at once, a half-made review is left alone, and the command that makes it keeps its token", async (t) => {
  const w = world(t);
  w.arm("append events.jsonl");
  await killedItself(await w.start(true));
  w.disarm();
  const token = w.token();
  const second = await w.start(false);
  assert.equal((await send(second, token, "review.read")).status, 404);
  assert.equal(w.helperLog().includes("STARTUP ERROR"), false);
  await second.stop();
  const third = await w.start(true);
  await assertHeld(third, token);
  assert.equal(w.meta().token, token);
  await third.stop();
});

test("a server killed after a post reached the log keeps the words, and says they are there", async (t) => {
  const w = world(t);
  const first = await w.start(true);
  const token = w.token();
  w.arm("append events.jsonl");
  assert.equal((await send(first, token, "events.append", { events: [COMMENT] })).status, 0, "no answer: the server is gone");
  await killedItself(first);
  w.disarm();
  const second = await w.start(false);
  assert.deepEqual(await assertHeld(second, token), ["keep these words"]);
  const again = await send(second, token, "events.append", { events: [COMMENT] });
  assert.deepEqual(again.body.duplicates, ["ev_words"]);
  await second.stop();
});

for (const write of ["append events.jsonl", "rename meta.json", "rename service.json"]) {
  test("a server killed registering an origin, after " + write + ", does it when asked again", async (t) => {
    const w = world(t);
    const first = await w.start(true);
    const token = w.token();
    assert.equal((await send(first, token, "events.append", { events: [COMMENT] })).status, 200);
    w.arm(write);
    await send(first, token, "review.write", { origins: [SECOND] });
    await killedItself(first);
    w.disarm();
    const second = await w.start(false);
    assert.deepEqual(await assertHeld(second, token), ["keep these words"]);
    assert.equal((await send(second, token, "review.write", { origins: [SECOND] })).status, 200);
    assert.deepEqual(w.meta().origins, [ORIGIN, SECOND]);
    assert.equal(w.meta().token, token);
    await second.stop();
  });
}
