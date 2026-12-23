/*
 * read-when: Changing src/server/sites/addresses.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import dgram from "node:dgram";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { FORWARD_PATH, createAddresses, envSeams } from "../../../../src/server/sites/addresses.ts";
import type { AddressOptions, Addresses, Lookup } from "../../../../src/server/sites/addresses.ts";
import { createNameServer, isLaheName } from "../../../../src/server/sites/name-server.ts";

const RESOLVER = "/etc/resolver/lahe";
const NO_PORT_80 = "port 80 does not reach the pages port 1483; addresses keep :1483";
const SILENT_PORT_80 = "port 80 did not answer the check in time; addresses keep :1483";
const NO_ANSWER = "the .lahe check got no answer in time; it runs again soon";
const SOMEONE_ELSE = "another program answers .lahe lookups on this computer, not Lahe's name server";
const NOT_SENT = "this computer does not send .lahe lookups to Lahe (" + RESOLVER + ")";

const load = createRequire(import.meta.url);

async function sharedPort(name: "freePort" | "freeUdpPort"): Promise<number> {
  const helpers: unknown = load("../../../helpers/free_port.js");
  assert.ok(typeof helpers === "object" && helpers !== null);
  const pick: unknown = Reflect.get(helpers, name);
  assert.ok(typeof pick === "function");
  const port: unknown = await Reflect.apply(pick, undefined, []);
  assert.ok(typeof port === "number");
  return port;
}

function ask(port: number, name: string): Promise<{ readonly address: string }> {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(7, 0);
  header.writeUInt16BE(0x0100, 2);
  header.writeUInt16BE(1, 4);
  const labels = name.split(".").flatMap((label) => [Buffer.from([label.length]), Buffer.from(label)]);
  const query = Buffer.concat([header, ...labels, Buffer.from([0, 0, 1, 0, 1])]);
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket("udp4");
    socket.once("message", () => {
      socket.close();
      resolve({ address: "127.0.0.1" });
    });
    socket.send(query, port, "127.0.0.1", (error) => {
      if (error !== null) reject(error);
    });
  });
}

function failing(code: string): Lookup {
  return () => Promise.reject(Object.assign(new Error("lookup failed: " + code), { code }));
}

async function listening(t: TestContext, server: net.Server): Promise<number> {
  const sockets = new Set<net.Socket>();
  server.on("connection", (socket) => sockets.add(socket));
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(() => {
    for (const socket of sockets) socket.destroy();
    server.close();
  });
  const address = server.address();
  assert.ok(address !== null && typeof address === "object");
  return address.port;
}

async function pagesServer(t: TestContext): Promise<{ server: http.Server; port: number }> {
  const server = http.createServer().on("request", (request: http.IncomingMessage, response: http.ServerResponse) => {
    request.resume();
    response.writeHead(404).end();
  });
  return { server, port: await listening(t, server) };
}

type ForwardMode = "forward" | "silent" | "broken" | "refused";

async function forward(t: TestContext, toPort: number): Promise<{ port: number; mode: ForwardMode }> {
  const sockets: net.Socket[] = [];
  const state: { port: number; mode: ForwardMode } = { port: 0, mode: "forward" };
  const server = net.createServer((client) => {
    sockets.push(client);
    client.on("error", () => client.destroy());
    if (state.mode === "broken") client.destroy();
    if (state.mode !== "forward") return;
    const upstream = net.connect(toPort, "127.0.0.1");
    sockets.push(upstream);
    upstream.on("error", () => client.destroy());
    client.pipe(upstream).pipe(client);
  });
  state.port = await listening(t, server);
  t.after(() => {
    for (const socket of sockets) socket.destroy();
  });
  return state;
}

interface Installed {
  readonly port_80?: boolean;
  readonly port_80_reason?: string;
  readonly lahe_names?: boolean;
  readonly resolver?: string;
  readonly name_server_port?: number;
}

function addresses(t: TestContext, installed: Installed | null, more: Partial<AddressOptions> = {}): Addresses {
  const made = createAddresses({ installed, pagesPort: 1483, pagesServers: [], intervalMs: 0, ...more });
  t.after(() => made.close());
  return made;
}

async function names(t: TestContext, lookup: (udp: number) => Lookup, more: Partial<AddressOptions> = {}) {
  const udp = await sharedPort("freeUdpPort");
  const lines: string[] = [];
  const made = addresses(
    t,
    { lahe_names: true, resolver: RESOLVER, name_server_port: udp },
    { lookup: lookup(udp), log: (line) => lines.push(line), ...more }
  );
  return { made, udp, lines };
}

async function turn(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
}

test("nothing is checked for an option install did not set up, and the recorded reason is kept", async (t) => {
  let asked = 0;
  const lookup: Lookup = () => {
    asked += 1;
    return Promise.resolve({ address: "127.0.0.1" });
  };
  const udp = await sharedPort("freeUdpPort");
  const none = addresses(t, null, { lookup });
  const off = addresses(t, { port_80: false, port_80_reason: "port 80 is held by httpd (pid 412)", name_server_port: udp }, { lookup });
  await none.start();
  await off.start();
  assert.equal(asked, 0);
  assert.equal(off.nameServerPort(), null);
  assert.deepEqual(none.report(), {
    port_free: { on: false, verified: false, reason: "not set up" },
    lahe_names: { on: false, verified: false, reason: "not set up" }
  });
  assert.deepEqual(off.report().port_free, { on: false, verified: false, reason: "port 80 is held by httpd (pid 412)" });
});

test("an option that is on says not checked yet, and the report is a copy", (t) => {
  const made = addresses(t, { port_80: true, lahe_names: true, resolver: RESOLVER });
  const report = made.report();
  assert.deepEqual(report.port_free, { on: true, verified: false, reason: "not checked yet" });
  assert.deepEqual(report.lahe_names, { on: true, verified: false, reason: "not checked yet" });
  assert.notEqual(made.report().port_free, report.port_free);
});

test("with the resolver recorded, the name server answers on the recorded port", async (t) => {
  const { made, udp } = await names(t, (port) => (name) => ask(port, name));
  await made.listen();
  assert.equal(made.nameServerPort(), udp);
});

test(".lahe is refused until our own name server sees a fresh random name", async (t) => {
  const asked: string[] = [];
  const changes: boolean[] = [];
  const { made, lines } = await names(
    t,
    (udp) => (name) => {
      asked.push(name);
      return ask(udp, name);
    },
    { onChange: (report) => changes.push(report.lahe_names.verified) }
  );
  assert.equal(made.laheNamesVerified(), false);
  await made.start();
  assert.equal(made.laheNamesVerified(), true);
  assert.deepEqual(made.report().lahe_names, { on: true, verified: true, reason: null });
  await made.verifyNow();
  assert.equal(new Set(asked).size, 2);
  assert.ok(asked.every((name) => isLaheName(name)));
  assert.deepEqual(changes, [true]);
  assert.deepEqual(lines, [".lahe names: verified"]);
});

test("a lookup that did not prove it turns .lahe off, and says which way it failed", async (t) => {
  const cases: readonly (readonly [string, (udp: number) => Lookup, string])[] = [
    ["another name", (udp) => () => ask(udp, "someone-else.lahe"), SOMEONE_ELSE],
    ["another program", () => () => Promise.resolve({ address: "127.0.0.1" }), SOMEONE_ELSE],
    ["no such name", () => failing("ENOTFOUND"), NOT_SENT],
    ["try again", () => failing("EAI_AGAIN"), NO_ANSWER],
    ["direct lookup timed out", () => failing("ETIMEOUT"), NO_ANSWER]
  ];
  for (const [name, lookup, reason] of cases) {
    const { made, lines } = await names(t, lookup);
    await made.start();
    assert.deepEqual(made.report().lahe_names, { on: true, verified: false, reason }, name);
    assert.deepEqual(lines, [".lahe names: off, " + reason], name);
  }
});

test("a proved .lahe survives two checks with no answer, in a row, and is off after three", async (t) => {
  let answer: "ours" | "none" | "refused" = "ours";
  const changes: boolean[] = [];
  const { made, lines } = await names(
    t,
    (udp) => (name) => (answer === "ours" ? ask(udp, name) : failing(answer === "none" ? "EAI_AGAIN" : "ENOTFOUND")(name)),
    { onChange: (report) => changes.push(report.lahe_names.verified) }
  );
  const checks = async (...answers: (typeof answer)[]): Promise<boolean> => {
    for (const next of answers) {
      answer = next;
      await made.verifyNow();
    }
    return made.laheNamesVerified();
  };
  await made.listen();
  assert.equal(await checks("ours", "none", "none"), true);
  assert.equal(await checks("ours", "none", "none"), true, "an answer in between starts the count again");
  assert.deepEqual(lines, [".lahe names: verified"], "a silence that changes nothing says nothing");
  assert.equal(await checks("none"), false);
  assert.equal(made.report().lahe_names.reason, NO_ANSWER);
  assert.equal(await checks("ours"), true);
  assert.equal(await checks("refused"), false, "a check that is refuted turns it off at once");
  assert.equal(made.report().lahe_names.reason, NOT_SENT);
  assert.equal(await checks("ours", "refused", "ours", "none", "none"), true);
  assert.deepEqual(changes, [true, false, true, false, true, false, true]);
});

test("a name server port another program holds turns .lahe off with that reason", async (t) => {
  const squatter = dgram.createSocket("udp4");
  await new Promise<void>((resolve) => {
    squatter.bind(0, "127.0.0.1", resolve);
  });
  t.after(() => squatter.close());
  const udp = squatter.address().port;
  const made = addresses(t, { lahe_names: true, resolver: RESOLVER, name_server_port: udp });
  await made.start();
  assert.equal(made.report().lahe_names.reason, "the name server could not answer on port " + String(udp) + " (EADDRINUSE)");
});

test("a lookup that never settles is no answer, and no second one is started until it does", async (t) => {
  let settle: () => void = () => undefined;
  let asked = 0;
  const { made } = await names(
    t,
    () => () => {
      asked += 1;
      return new Promise((resolve) => {
        settle = () => {
          resolve({ address: "127.0.0.1" });
        };
      });
    },
    { limitMs: 20 }
  );
  await made.listen();
  const held = setTimeout(() => undefined, 10_000);
  t.after(() => {
    clearTimeout(held);
  });
  await made.verifyNow();
  assert.equal(made.report().lahe_names.reason, NO_ANSWER);
  await made.verifyNow();
  assert.equal(asked, 1);
  settle();
  await turn();
  await made.verifyNow();
  assert.equal(asked, 2);
});

test("addresses print with the pages port until the forward is proved, and again once it is refused", async (t) => {
  const pages = await pagesServer(t);
  const relay = await forward(t, pages.port);
  const changes: boolean[] = [];
  const made = addresses(
    t,
    { port_80: true },
    { pagesServers: [pages.server], forwardPort: relay.port, onChange: (report) => changes.push(report.port_free.verified) }
  );
  assert.equal(made.printedPort(), 1483);
  await made.start();
  assert.deepEqual(made.report().port_free, { on: true, verified: true, reason: null });
  assert.equal(made.printedPort(), 80);
  const refused = addresses(t, { port_80: true }, { pagesServers: [pages.server], forwardPort: await sharedPort("freePort") });
  await refused.verifyNow();
  assert.equal(refused.report().port_free.reason, NO_PORT_80);
  assert.deepEqual(changes, [true]);
});

test("another server answering on port 80 is not the forward", async (t) => {
  const pages = await pagesServer(t);
  const squatter = await pagesServer(t);
  const made = addresses(t, { port_80: true }, { pagesServers: [pages.server], forwardPort: squatter.port });
  await made.start();
  assert.deepEqual(made.report().port_free, { on: true, verified: false, reason: NO_PORT_80 });
});

test("a proved forward survives two silent checks and is off after three", async (t) => {
  for (const mode of ["silent", "broken"] as const) {
    const pages = await pagesServer(t);
    const relay = await forward(t, pages.port);
    const lines: string[] = [];
    const made = addresses(
      t,
      { port_80: true },
      { pagesServers: [pages.server], forwardPort: relay.port, limitMs: 100, log: (line) => lines.push(line) }
    );
    await made.verifyNow();
    relay.mode = mode;
    await made.verifyNow();
    await made.verifyNow();
    assert.equal(made.printedPort(), 80, mode);
    await made.verifyNow();
    assert.deepEqual(made.report().port_free, { on: true, verified: false, reason: SILENT_PORT_80 }, mode);
    assert.deepEqual(lines, ["port-free addresses: verified", "port-free addresses: off, " + SILENT_PORT_80], mode);
  }
});

test("with nothing proved yet, a silent port 80 says so from the first check", async (t) => {
  const made = addresses(t, { port_80: true }, { forwardPort: await listening(t, net.createServer()), limitMs: 50 });
  await made.verifyNow();
  assert.equal(made.report().port_free.reason, SILENT_PORT_80);
});

test("close ends a check that is waiting, and it reports and calls nothing", async (t) => {
  let changes = 0;
  const lines: string[] = [];
  const made = addresses(
    t,
    { port_80: true },
    {
      forwardPort: await listening(t, net.createServer()),
      onChange: () => {
        changes += 1;
      },
      log: (line) => lines.push(line)
    }
  );
  const checking = made.verifyNow();
  await turn();
  await made.close();
  await checking;
  assert.equal(changes, 0);
  assert.deepEqual(lines, []);
});

test("after no answer the next check is in 30 seconds, then doubling to 5 minutes, and 5 minutes after an answer", async (t) => {
  let code = "EAI_AGAIN";
  let asked = 0;
  const { made } = await names(
    t,
    () => (name) => {
      asked += 1;
      return failing(code)(name);
    },
    { intervalMs: 300_000 }
  );
  await made.listen();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  made.schedule();
  await made.verifyNow();
  const next = async (seconds: number): Promise<void> => {
    const before = asked;
    t.mock.timers.tick(seconds * 1000 - 1);
    await turn();
    assert.equal(asked, before, "early at " + String(seconds));
    t.mock.timers.tick(1);
    await turn();
    assert.equal(asked, before + 1, "late at " + String(seconds));
  };
  for (const seconds of [30, 60, 120, 240, 300]) await next(seconds);
  code = "ENOTFOUND";
  await next(300);
  await next(300);
  code = "EAI_AGAIN";
  await next(300);
  await next(30);
});

test("an interval of 0 arms nothing", async (t) => {
  let asked = 0;
  const { made } = await names(t, () => (name) => {
    asked += 1;
    return failing("EAI_AGAIN")(name);
  });
  await made.listen();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  made.schedule();
  await made.verifyNow();
  t.mock.timers.tick(3_600_000);
  await turn();
  assert.equal(asked, 1);
});

test("a flood while a check waits holds nothing, and is not taken for the proof", async (t) => {
  const pages = await pagesServer(t);
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { made, udp } = await names(t, () => () => held.then(() => ({ address: "127.0.0.1" })), {
    pagesServers: [pages.server]
  });
  await made.listen();
  const checking = made.verifyNow();
  await turn();
  for (let i = 0; i < 50; i += 1) {
    await new Promise((resolve) => {
      http.get({ host: "127.0.0.1", port: pages.port, path: FORWARD_PATH + "flood" + String(i) }, (response) => {
        response.resume();
        response.on("end", resolve);
      });
    });
    await ask(udp, "flood" + String(i) + ".lahe");
  }
  release();
  await checking;
  assert.deepEqual(made.report().lahe_names, { on: true, verified: false, reason: SOMEONE_ELSE });
});

function tempDir(t: TestContext): string {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-addresses-")));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

test("the test settings take only a port, and a name server on 127.0.0.1", async (t) => {
  const tmp = tempDir(t);
  assert.deepEqual(envSeams({}, tmp), { ignored: [] });
  assert.equal(envSeams({ LAHE_FORWARD_CHECK_PORT: "5123" }, tmp).forwardPort, 5123);
  for (const bad of ["80; rm", "0", "65536", "1.5"]) {
    assert.equal(envSeams({ LAHE_FORWARD_CHECK_PORT: bad }, tmp).forwardPort, undefined, bad);
  }
  assert.equal(envSeams({ LAHE_NAME_CHECK_SERVER: "8.8.8.8:53" }, tmp).lookup, undefined);
  const seen: string[] = [];
  const server = createNameServer({ port: 0, onQuery: (name) => seen.push(name) });
  await server.start();
  t.after(() => server.close());
  const { lookup } = envSeams({ LAHE_NAME_CHECK_SERVER: "127.0.0.1:" + String(server.port()) }, tmp);
  assert.ok(lookup);
  assert.equal((await lookup("check-1.lahe")).address, "127.0.0.1");
  assert.deepEqual(seen, ["check-1.lahe"]);
});

test("the test settings are ignored, and logged, for a state folder outside the temp folder", (t) => {
  const env = { LAHE_FORWARD_CHECK_PORT: "5123", LAHE_NAME_CHECK_SERVER: "127.0.0.1:5353" };
  const real = path.join(os.homedir(), ".local", "state", "lahe");
  for (const dir of [real, os.tmpdir(), "", undefined]) {
    assert.deepEqual(envSeams(env, dir), { ignored: ["LAHE_FORWARD_CHECK_PORT", "LAHE_NAME_CHECK_SERVER"] }, String(dir));
  }
  const saved = { ...process.env };
  Object.assign(process.env, env);
  t.after(() => {
    process.env = saved;
  });
  const lines: string[] = [];
  addresses(t, null, { stateDir: real, log: (line) => lines.push(line) });
  assert.deepEqual(lines, [
    "ignoring LAHE_FORWARD_CHECK_PORT and LAHE_NAME_CHECK_SERVER: test settings, honored only for a state folder under the temp folder"
  ]);
});

test("a name our server saw counts, though the lookup itself never came back", async (t) => {
  const { made } = await names(
    t,
    (udp) => (name) => ask(udp, name).then(() => new Promise<never>(() => undefined)),
    { limitMs: 200 }
  );
  await made.listen();
  const held = setTimeout(() => undefined, 10_000);
  t.after(() => {
    clearTimeout(held);
  });
  await made.verifyNow();
  assert.equal(made.laheNamesVerified(), true);
});

test("a proof from the last server counts until the first check, which confirms it or ends it", async (t) => {
  const cases: readonly (readonly [string, (udp: number) => Lookup, boolean, string | null])[] = [
    ["confirmed", (udp) => (name) => ask(udp, name), true, null],
    ["no answer", () => failing("EAI_AGAIN"), false, NO_ANSWER],
    ["refuted", () => failing("ENOTFOUND"), false, NOT_SENT]
  ];
  for (const [what, lookup, verified, reason] of cases) {
    const told: boolean[] = [];
    const { made, udp, lines } = await names(t, lookup, { proved: true, onChange: (report) => told.push(report.lahe_names.verified) });
    await made.listen();
    assert.equal(made.laheNamesVerified(), true, what);
    assert.equal(made.laheProvedOn(), null, "it is not this server's own proof yet");
    await made.verifyNow();
    assert.deepEqual(made.report().lahe_names, { on: true, verified, reason }, what);
    assert.equal(made.laheProvedOn(), verified ? udp : null);
    assert.deepEqual(told, [verified], "the file is written with what the check found");
    assert.match(lines[0] ?? "", /^\.lahe names: taken as verified/);
  }
});

test("a proof that was confirmed survives two silent checks like any other", async (t) => {
  let answering = true;
  const { made } = await names(t, (udp) => (name) => (answering ? ask(udp, name) : failing("EAI_AGAIN")(name)), { proved: true });
  await made.start();
  answering = false;
  await made.verifyNow();
  await made.verifyNow();
  assert.equal(made.laheNamesVerified(), true);
  await made.verifyNow();
  assert.equal(made.laheNamesVerified(), false);
});

test("a proof from the last server is nothing without a name server of our own, or with .lahe not set up", async (t) => {
  const squatter = dgram.createSocket("udp4");
  await new Promise<void>((resolve) => {
    squatter.bind(0, "127.0.0.1", resolve);
  });
  t.after(() => squatter.close());
  const made = addresses(t, { lahe_names: true, resolver: RESOLVER, name_server_port: squatter.address().port }, { proved: true });
  await made.listen();
  assert.equal(made.laheNamesVerified(), false, "before any check has run");
  assert.equal(addresses(t, null, { proved: true }).laheNamesVerified(), false);
});
