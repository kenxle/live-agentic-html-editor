/*
 * read-when: A test of the status.read route, its checks or what lahe status asks of it, fails.
 */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { BIN } from "../../../../src/cli/server/clone.ts";
import { askStatus } from "../../../../src/cli/server/signed-ask.ts";
import { runStatus } from "../../../../src/cli/status/run-status.ts";
import { parseStatus } from "../../../../src/cli/status/status-args.ts";
import { HEADER } from "../../../../src/contract/headers.ts";
import { checkProofRequest, createNonceCache, hmacHex, proofSignedString, sha256Hex } from "../../../../src/server/http/proof.ts";
import { ensureCliSecret, readCliSecret } from "../../../../src/server/sites/cli-secret.ts";
import { sharedPort, until } from "../server/rig.ts";
import { world } from "./rig.ts";
import type { World } from "./rig.ts";

const PATH = "/lahe/v1/status";

async function serving(t: TestContext): Promise<{ w: World; port: number; secret: string }> {
  let ended: Promise<unknown> = Promise.resolve();
  let stop = (): void => undefined;
  t.after(async () => {
    stop();
    await ended;
  });
  const w = world(t);
  w.review("r1", "s1");
  w.item("r1", "c1", "open work");
  w.item("r1", "c2", "a draft", "draft");
  w.review("r2", "s2");
  const port = await sharedPort();
  const child = spawn(process.execPath, [BIN, "serve", "--port", String(port), "--state-dir", w.dir], {
    env: { ...process.env, LAHE_PAGES_PORT: "0", LAHE_DIRECT_LAUNCH: "off" },
    stdio: "ignore"
  });
  ended = new Promise((resolve) => {
    child.once("exit", resolve);
  });
  stop = (): void => {
    child.kill("SIGTERM");
  };
  await until(async () => (await askStatus(w.dir, port, null)) !== null, "the server to answer status.read");
  return { w, port, secret: ensureCliSecret(w.dir) };
}

interface Sent {
  readonly headers?: Record<string, string>;
  readonly secret?: string;
  readonly ts?: number;
  readonly nonce?: string;
}

function send(port: number, secret: string, sent: Sent = {}): Promise<{ status: number; body: string }> {
  const ts = String(sent.ts ?? Date.now());
  const nonce = sent.nonce ?? sha256Hex(String(Math.random())).slice(0, 32);
  const mac = hmacHex(sent.secret ?? secret, proofSignedString("GET", PATH, ts, nonce, sha256Hex("")));
  const headers = { [HEADER.PROOF_TS]: ts, [HEADER.PROOF_NONCE]: nonce, [HEADER.PROOF]: mac, ...sent.headers };
  return new Promise((resolve, reject) => {
    http.get({ host: "127.0.0.1", port, path: PATH, headers, agent: false }, (answer) => {
      let body = "";
      answer.on("data", (part: Buffer) => (body += part.toString("utf8")));
      answer.on("end", () => {
        resolve({ status: answer.statusCode ?? 0, body });
      });
    }).on("error", reject);
  });
}

test("a signed ask gives ids, sessions, counts and two times, and no token or word of a page", async (t) => {
  const { w, port, secret } = await serving(t);
  const all = await askStatus(w.dir, port, null);
  assert.deepEqual(all, {
    complete: true,
    reviews: [
      { id: "r1", session: "s1", ready: 1, drafts: 1, page_last_seen_at: null, last_heal_at: null },
      { id: "r2", session: "s2", ready: 0, drafts: 0, page_last_seen_at: null, last_heal_at: null }
    ]
  });
  assert.deepEqual((await askStatus(w.dir, port, "s2"))?.reviews.map((one) => one.id), ["r2"]);
  const raw = await send(port, secret);
  assert.equal(raw.status, 200);
  assert.doesNotMatch(raw.body, /tttt|open work|report\.html/);
});

test("each check of a signed route refuses status.read", async (t) => {
  const { port, secret } = await serving(t);
  const refused: readonly [string, Sent][] = [
    ["another host", { headers: { host: "evil.example" } }],
    ["a browser's header", { headers: { "sec-fetch-site": "same-origin" } }],
    ["an origin", { headers: { origin: "http://127.0.0.1:1" } }],
    ["the raw secret", { headers: { [HEADER.CLI_SECRET]: secret } }],
    ["no proof", { headers: { [HEADER.PROOF]: "" } }],
    ["another secret", { secret: "0".repeat(64) }],
    ["an old time", { ts: Date.now() - 120000 }]
  ];
  for (const [name, sent] of refused) assert.notEqual((await send(port, secret, sent)).status, 200, name);
  const nonce = "a".repeat(32);
  assert.equal((await send(port, secret, { nonce })).status, 200);
  assert.notEqual((await send(port, secret, { nonce })).status, 200, "the same nonce twice");
});

test("an answer that is not signed with this folder's secret is not believed", async (t) => {
  const w = world(t);
  ensureCliSecret(w.dir);
  const fake = http.createServer((request, response) => {
    request.resume();
    response.writeHead(200, { [HEADER.PROOF_REPLY]: "0".repeat(64) });
    response.end(JSON.stringify({ complete: true, reviews: [] }));
  });
  const port = await sharedPort();
  await new Promise<void>((resolve) => {
    fake.listen(port, "127.0.0.1", resolve);
  });
  t.after(() => {
    fake.close();
  });
  assert.notEqual(readCliSecret(w.dir), null);
  assert.equal(await askStatus(w.dir, port, null), null);
});

test("a plain status asks review.read only for a review with something open or a draft", async (t) => {
  const { w, port } = await serving(t);
  assert.ok(fs.existsSync(w.dir));
  const asked: string[] = [];
  const parsed = parseStatus([]);
  assert.ok(parsed.state === "ok");
  let out = "";
  const code = await runStatus(parsed.args, w.dir, { out: (text) => void (out += text), err: () => undefined }, Date.now(), {
    fetch: (input, init) => {
      asked.push(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      return fetch(input, init);
    }
  });
  assert.equal(code, 0);
  assert.equal(asked.length, 1);
  assert.match(asked[0] ?? "", /review=r1/);
  assert.match(out, /^review r2$/m);
  assert.ok(port > 0);
});

test("over 300 reviews with nothing open, a plain status asks about none of them one by one", async (t) => {
  const { w } = await serving(t);
  for (let n = 0; n < 300; n += 1) w.review("q" + String(n), "s2");
  let asked = 0;
  const parsed = parseStatus([]);
  assert.ok(parsed.state === "ok");
  const code = await runStatus(parsed.args, w.dir, { out: () => undefined, err: () => undefined }, Date.now(), {
    fetch: (input, init) => {
      asked += 1;
      return fetch(input, init);
    }
  });
  assert.equal(code, 0);
  assert.equal(asked, 1);
});

test("a drain with a server reads no meta.json of another session", async (t) => {
  const { w } = await serving(t);
  const read = fs.readFileSync;
  const metas: string[] = [];
  t.mock.method(fs, "readFileSync", (...args: Parameters<typeof read>) => {
    const file = String(args[0]);
    if (file.startsWith(w.dir) && file.endsWith("meta.json")) metas.push(path.basename(path.dirname(file)));
    return read(...args);
  });
  const parsed = parseStatus(["--session", "s1", "--json", "--quiet"]);
  assert.ok(parsed.state === "ok");
  assert.equal(await runStatus(parsed.args, w.dir, { out: () => undefined, err: () => undefined }, Date.now()), 0);
  assert.deepEqual([...new Set(metas)], ["r1"]);
});

test("the check itself refuses another host and a time outside the window for status.read", () => {
  const secret = "1".repeat(64);
  const now = 1_800_000_000_000;
  const check = (host: string, ts: number): boolean => {
    const nonce = "b".repeat(32);
    const headers = {
      host,
      [HEADER.PROOF_TS]: String(ts),
      [HEADER.PROOF_NONCE]: nonce,
      [HEADER.PROOF]: hmacHex(secret, proofSignedString("GET", PATH, String(ts), nonce, sha256Hex("")))
    };
    const asked = { routeName: "status.read" as const, headers, method: "GET", target: PATH };
    return checkProofRequest(asked, secret, now, createNonceCache()).ok;
  };
  assert.equal(check("127.0.0.1:1", now), true);
  assert.equal(check("evil.example", now), false);
  assert.equal(check("127.0.0.1:1", now - 120000), false);
});
