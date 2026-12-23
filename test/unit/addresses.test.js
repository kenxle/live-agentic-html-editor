// read-when: Changing how the helper proves a page address works before using it (src/service/addresses.js), or when its tests fail.

// The helper proves each address option works before it is used. These run a
// whole helper in this process; the checks' own rules are tested in
// test/unit/server/sites/addresses.test.ts.
//
// The system resolver is a stub the test passes in, and "port 80" is a free
// port with a small TCP relay standing in for the pf forward. Nothing here
// runs sudo, writes /etc/resolver, or loads a pf rule. Every server and relay
// is closed in teardown.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const dgram = require("node:dgram");
const http = require("node:http");
const net = require("node:net");

const { freePort, freeUdpPort } = require("../helpers/free_port.js");

/** A DNS A query for one name. */
function query(name) {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(7, 0);
  header.writeUInt16BE(0x0100, 2);
  header.writeUInt16BE(1, 4);
  const parts = [header];
  name.split(".").forEach((label) => parts.push(Buffer.from([label.length]), Buffer.from(label)));
  parts.push(Buffer.from([0, 0, 1, 0, 1]));
  return Buffer.concat(parts);
}

/** A stand-in system resolver that sends the lookup to a name server on this port. */
function resolverTo(port, rename) {
  return (name) => new Promise((resolve, reject) => {
    const socket = dgram.createSocket("udp4");
    socket.once("message", () => {
      socket.close();
      resolve({ address: "127.0.0.1", family: 4 });
    });
    socket.send(query(rename ? rename(name) : name), port, "127.0.0.1", (err) => { if (err) reject(err); });
  });
}

function installed(extra) {
  return Object.assign({ system: "macos", label: "lahe-test", port: 1, lahe_names: false, port_80: false }, extra || {});
}

/** A TCP relay from a free port to the pages port: the pf forward, played by the test. */
async function relay(t, toPort) {
  const sockets = new Set();
  const server = net.createServer((client) => {
    const upstream = net.connect(toPort, "127.0.0.1");
    sockets.add(client);
    sockets.add(upstream);
    client.pipe(upstream).pipe(client);
    const end = () => { client.destroy(); upstream.destroy(); };
    client.on("error", end);
    upstream.on("error", end);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const close = () => new Promise((resolve) => {
    sockets.forEach((s) => s.destroy());
    server.close(() => resolve());
  });
  t.after(close);
  return { port: server.address().port, close };
}

// --- in the helper -------------------------------------------------------------

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const protocol = require("../../src/shared/protocol.js");
const service = require("../../src/service/index.js");
const stateDir = require("../../src/service/state_dir.js");
const loginItem = require("../../src/service/login_item.js");
const { pollUntil } = require("../helpers/poll.js");

function tempState() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-addresses-")));
  const dir = path.join(root, "state");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function pagesBlock(dir) {
  return JSON.parse(fs.readFileSync(stateDir.readyPath(dir), "utf8")).pages;
}

test("V55, V57 in the helper: the name server starts from install.json, and service.json says .lahe is proved", async (t) => {
  const dir = tempState();
  const port = await freePort();
  const udp = await freeUdpPort();
  loginItem.writeInstall(dir, installed({ port, lahe_names: true, resolver: "/etc/resolver/lahe", name_server_port: udp }));
  const helper = await service.serve({
    port, stateDir: dir, quiet: true, alwaysOn: true, pagesPort: 0,
    addresses: { lookup: resolverTo(udp), intervalMs: 0 }
  });
  t.after(() => helper.close());
  assert.equal(helper.addresses().nameServerPort(), udp);
  // The check runs after the helper is ready, and rewrites service.json when
  // it lands.
  await pollUntil(() => pagesBlock(dir).lahe_names.verified === true, { timeoutMs: 5000, message: ".lahe to be proved" });
  assert.deepEqual(pagesBlock(dir).lahe_names, { on: true, verified: true, reason: null });
  assert.match(fs.readFileSync(stateDir.helperLogPath(dir), "utf8"), /\.lahe names: verified/);
});

test("a proved .lahe page is served from the first moment of a restart, and a proof nobody confirms is not handed on", async (t) => {
  const { raw } = require("../helpers/sites_world.js");
  const dir = tempState();
  const root = path.dirname(dir);
  const port = await freePort();
  const pagesPort = await freePort();
  const udp = await freeUdpPort();
  const resolver = path.join(root, "resolver");
  fs.writeFileSync(resolver, "# lahe-managed\nport " + udp + "\n");
  fs.writeFileSync(path.join(root, "a.html"), "<p>here</p>");
  loginItem.writeInstall(dir, installed({ port, lahe_names: true, resolver, name_server_port: udp }));
  const start = (lookup) => service.serve({ port, stateDir: dir, sitesHome: root, quiet: true, alwaysOn: true, pagesPort, addresses: { lookup, intervalMs: 0 } });
  const never = () => new Promise(() => {});
  const page = (name) => raw(pagesPort, { path: "/a.html", headers: { host: name + ".lahe:" + pagesPort } });

  const first = await start(resolverTo(udp));
  t.after(() => first.close());
  const { name } = first.sites.bind({ root, mode: "folder", entry: "a.html" });
  await first.addresses().verifyNow();
  assert.equal(pagesBlock(dir).lahe_proved_on, udp);
  await first.close();

  const second = await start(never);
  t.after(() => second.close());
  assert.equal((await page(name)).status, 200, "its own first check has no answer yet");
  assert.equal(pagesBlock(dir).lahe_names.verified, true);
  assert.equal(pagesBlock(dir).lahe_proved_on, undefined);
  await second.close();

  const third = await start(never);
  t.after(() => third.close());
  assert.equal((await page(name)).status, 400, "a proof is handed on once");
});

test("V76 in the helper: service.json prints port 80 once the forward is proved, and the pages port once it is gone", async (t) => {
  const dir = tempState();
  const port = await freePort();
  const pagesPort = await freePort();
  const forward = await relay(t, pagesPort);
  loginItem.writeInstall(dir, installed({ port, port_80: true, forward_rule: "/etc/pf.anchors/lahe" }));
  const helper = await service.serve({
    port, stateDir: dir, quiet: true, alwaysOn: true, pagesPort,
    addresses: { forwardPort: forward.port, intervalMs: 0 }
  });
  t.after(() => helper.close());
  await pollUntil(() => pagesBlock(dir).printed_port === 80, { timeoutMs: 5000, message: "the forward to be proved" });
  assert.equal(pagesBlock(dir).port_free.verified, true);
  await forward.close();
  await helper.addresses().verifyNow();
  assert.equal(pagesBlock(dir).printed_port, pagesPort, "service.json is rewritten when the proof changes");
  assert.equal(pagesBlock(dir).port_free.verified, false);
});

test("a helper with no install prints the pages port and has both options off", async (t) => {
  const dir = tempState();
  const port = await freePort();
  const helper = await service.serve({ port, stateDir: dir, quiet: true, pagesPort: 0 });
  t.after(() => helper.close());
  const pages = pagesBlock(dir);
  assert.equal(pages.printed_port, helper.pagesPort);
  assert.deepEqual(pages.port_free, { on: false, verified: false, reason: "not set up" });
  assert.deepEqual(pages.lahe_names, { on: false, verified: false, reason: "not set up" });
});

// The helper is ready, and says so in service.json, before a slow address
// check finishes. A CLI that waits for /health and then reads service.json (to
// stop the helper by its pid, say) must never find /health up with no
// service.json: under load, `lahe install` did, and refused its own helper as
// "not this state folder's helper".
test("service.json is written as soon as the helper answers, before a slow .lahe check finishes", async (t) => {
  const dir = tempState();
  const port = await freePort();
  const udp = await freeUdpPort();
  loginItem.writeInstall(dir, installed({ port, lahe_names: true, resolver: "/etc/resolver/lahe", name_server_port: udp }));
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  // The system resolver, slow: it answers only when the test lets it.
  const lookup = (name) => held.then(() => resolverTo(udp)(name));
  const starting = service.serve({
    port, stateDir: dir, quiet: true, alwaysOn: true, pagesPort: 0,
    addresses: { lookup, intervalMs: 0 }
  });
  t.after(async () => { release(); (await starting).close(); });
  await pollUntil(() => fs.existsSync(stateDir.readyPath(dir)), {
    timeoutMs: 2000,
    message: "service.json while the .lahe check is still waiting on the resolver"
  });
  assert.equal(pagesBlock(dir).lahe_names.verified, false, "not proved yet");
  const helper = await starting;
  assert.equal(helper.addresses().nameServerPort(), udp, "the name server is already up");
  release();
  await pollUntil(() => pagesBlock(dir).lahe_names.verified === true, {
    timeoutMs: 5000,
    message: "service.json to say .lahe is proved once the check finishes"
  });
});

