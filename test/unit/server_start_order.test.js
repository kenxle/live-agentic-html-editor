/*
 * read-when: Changing the order of the helper's start, or what a start that fails half way leaves on the disk.
 */

// The order of the start is what keeps a command from finding half a helper.
// Each case here is one step that would do harm if it came sooner. More of them
// are in helper_starting (everything is read before anything is answered),
// failed_start (the layer before the ports), stop_holds, second_server and
// addresses (service.json does not wait for a slow check).

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");

const loginItem = require("../../src/server/system/install-record.ts");
const service = require("../../src/server/main.ts");
const { freePort, freeUdpPort, portInUse } = require("../helpers/free_port.js");
const { raw, tempRoot } = require("../helpers/sites_world.js");
const protocol = require("../../src/contract/routes.ts");

const LABEL = "lahe-test-" + process.pid;
const LOGIN = { env: { XPC_SERVICE_NAME: LABEL }, ppid: 1 };
const REVIEW = "r_order";

/** A state folder that the menu's Stop holds, with a login item, and what an earlier helper left. */
async function world() {
  const root = tempRoot("lahe-order-");
  const dir = path.join(root, "state");
  fs.mkdirSync(dir);
  const port = await freePort();
  loginItem.writeInstall(dir, { system: "macos", label: LABEL, port, login_item: "x.plist" });
  fs.writeFileSync(path.join(dir, "stopped.json"), JSON.stringify({ by: "menu bar", at: "2026-12-01T00:00:00.000Z" }));
  fs.writeFileSync(path.join(dir, "stop-when-quiet.json"), JSON.stringify({ asked_at: "2026-12-01T00:00:00.000Z" }));
  const last = JSON.stringify({ port, pid: 999999, started_at: "2026-12-01T00:00:00.000Z" });
  fs.writeFileSync(path.join(dir, "service.json"), last);
  const options = { port, pagesPort: await freePort(), stateDir: dir, sitesHome: root, quiet: true, alwaysOn: true, launch: LOGIN };
  return { root, dir, port, last, options, has: (name) => fs.existsSync(path.join(dir, name)), text: (name) => fs.readFileSync(path.join(dir, name), "utf8") };
}

/** `count` reviews, with nothing else about them on the disk. */
function withReviews(dir, count) {
  for (let i = 0; i < count; i += 1) {
    const id = "r" + String(i).padStart(4, "0");
    fs.mkdirSync(path.join(dir, "reviews", id), { recursive: true });
    fs.writeFileSync(path.join(dir, "reviews", id, "meta.json"), JSON.stringify({ id, token: "t" + i, origins: ["null"], created_at: "2026-10-01T00:00:00.000Z" }));
    fs.writeFileSync(path.join(dir, "reviews", id, "events.jsonl"), "");
  }
}

test("the state folder's files are made and taken away in the order of the start", async (t) => {
  const w = await world();
  const order = [];
  const note = (what) => (...args) => {
    const name = path.basename(String(args[what === "made" ? 1 : 0]));
    if (["cli-secret", "service.json", "stopped.json", "stop-when-quiet.json"].includes(name)) order.push(what + " " + name);
  };
  const rename = fs.renameSync;
  const unlink = fs.unlinkSync;
  const write = fs.writeFileSync;
  let found = null;
  t.mock.method(fs, "writeFileSync", (...args) => {
    if (path.basename(String(args[0])) === "state-id") order.push("made state-id");
    return write(...args);
  });
  t.mock.method(fs, "renameSync", (...args) => {
    rename(...args);
    note("made")(...args);
    if (path.basename(String(args[1])) !== "service.json" || found) return;
    const ready = JSON.parse(w.text("service.json"));
    // What a command that finds this file uses next.
    found = { secret: w.has("cli-secret"), review: w.has(path.join("reviews", REVIEW, "meta.json")), token: Boolean(ready.reviews[REVIEW]?.token), held: w.has("stopped.json") };
  });
  t.mock.method(fs, "unlinkSync", (...args) => {
    unlink(...args);
    note("took away")(...args);
  });
  const helper = await service.serve(Object.assign({ reviews: [REVIEW] }, w.options));
  t.after(() => helper.close());
  assert.deepEqual(order.filter((one, i) => order.indexOf(one) === i), [
    "made state-id", "made cli-secret", "made service.json", "took away stopped.json", "took away stop-when-quiet.json"
  ]);
  assert.deepEqual(found, { secret: true, review: true, token: true, held: true });
});

/** Everything a start that failed must leave as it was. */
async function assertUntouched(w, t, failing, reason) {
  await assert.rejects(service.serve(Object.assign({}, w.options, failing)), reason);
  assert.equal(w.text("service.json"), w.last, "the last helper's file stands");
  assert.equal(w.has("stopped.json"), true, "the person's Stop still holds");
  assert.equal(w.has("stop-when-quiet.json"), true, "and so does the wish to stop");
}

test("a start that fails on a taken port changes nothing the next one needs", async (t) => {
  const w = await world();
  const holder = net.createServer();
  await new Promise((resolve) => holder.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => holder.close(resolve)));
  await assertUntouched(w, t, { pagesPort: holder.address().port }, /the pages port \d+ is taken by another program/);
  assert.equal(await portInUse(w.port), false);
});

test("a start that fails while it reads changes nothing the next one needs, and gives back its ports", async (t) => {
  const w = await world();
  fs.mkdirSync(path.join(w.dir, "cli-secret"));
  await assertUntouched(w, t, {}, /cli-secret|EISDIR|ENOTEMPTY|EEXIST|directory/);
  assert.equal(await portInUse(w.port), false);
  assert.equal(await portInUse(w.options.pagesPort), false);
});

test("a folder inside a checkout, and an origin that no review was named for, are refused before anything is made", async () => {
  const root = tempRoot("lahe-order-");
  fs.mkdirSync(path.join(root, ".git"));
  const port = await freePort();
  await assert.rejects(service.serve({ port, pagesPort: 0, stateDir: path.join(root, "state"), quiet: true }), /must sit outside any checkout/);
  assert.equal(fs.existsSync(path.join(root, "state")), false);
  const dir = path.join(tempRoot("lahe-order-"), "state");
  await assert.rejects(service.serve({ port, pagesPort: 0, stateDir: dir, quiet: true, origins: ["http://localhost:3000"] }), { message: "--origin needs --review" });
  assert.equal(fs.existsSync(dir), false);
});

test("the folder has its id before the first answer, so a command is never told of a helper without one", async (t) => {
  const root = tempRoot("lahe-order-");
  const dir = path.join(root, "state");
  withReviews(dir, 1000);
  const port = await freePort();
  const start = service.serve({ port, pagesPort: 0, stateDir: dir, sitesHome: root, quiet: true });
  t.after(async () => (await start).close());
  let first = null;
  while (first === null) {
    first = await raw(port, { path: protocol.route("health").path, headers: { host: "127.0.0.1:" + port } }).catch(() => null);
  }
  assert.equal(first.json.starting, true);
  assert.equal(first.json.state_id, fs.readFileSync(path.join(dir, "state-id"), "utf8").trim());
});

test("a name server that cannot start is no reason not to serve", async (t) => {
  const w = await world();
  const udp = await freeUdpPort();
  const holder = require("node:dgram").createSocket("udp4");
  await new Promise((resolve) => holder.bind(udp, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => holder.close(resolve)));
  loginItem.writeInstall(w.dir, { system: "macos", label: LABEL, port: w.port, lahe_names: true, resolver: "/etc/resolver/lahe", name_server_port: udp });
  const helper = await service.serve(w.options);
  t.after(() => helper.close());
  await helper.addresses().verifyNow();
  assert.match(JSON.parse(w.text("service.json")).pages.lahe_names.reason, /the name server could not answer on port/);
});

test("a start with 300 reviews reads each meta.json once and no review's log", async (t) => {
  const root = tempRoot("lahe-order-");
  const dir = path.join(root, "state");
  withReviews(dir, 300);
  const read = [];
  const real = fs.readFileSync;
  const open = fs.openSync;
  const spies = [
    t.mock.method(fs, "readFileSync", (...args) => { read.push(String(args[0])); return real(...args); }),
    t.mock.method(fs, "openSync", (...args) => { read.push(String(args[0])); return open(...args); })
  ];
  // Read before the first request is answered: the look ahead for the menu bar comes behind that.
  let atReady = null;
  const schedule = () => { atReady = read.slice(); };
  const helper = await service.serve({ port: 0, pagesPort: 0, stateDir: dir, sitesHome: root, quiet: true, schedule });
  spies.forEach((spy) => spy.mock.restore());
  t.after(() => helper.close());
  const count = (name) => atReady.filter((file) => path.basename(file) === name).length;
  assert.equal(count("meta.json"), 300);
  assert.equal(count("events.jsonl"), 0);
});

test("20 asks for health touch no file", async (t) => {
  const root = tempRoot("lahe-order-");
  const helper = await service.serve({ port: 0, pagesPort: 0, stateDir: path.join(root, "state"), sitesHome: root, quiet: true, schedule: () => null });
  t.after(() => helper.close());
  const ask = () => raw(helper.port, { path: protocol.route("health").path, headers: { host: "127.0.0.1:" + helper.port } });
  // What goes on behind the start is over by the second answer.
  await ask();
  await ask();
  const spies = ["readFileSync", "statSync", "openSync", "readdirSync"].map((name) => t.mock.method(fs, name));
  for (let i = 0; i < 20; i += 1) assert.equal((await ask()).status, 200);
  const touched = spies.flatMap((spy) => spy.mock.calls.map((call) => String(call.arguments[0])));
  spies.forEach((spy) => spy.mock.restore());
  assert.deepEqual(touched, []);
});
