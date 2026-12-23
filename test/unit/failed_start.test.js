/*
 * read-when: Changing what a helper that cannot start leaves behind, or when lahe serve hangs or keeps a port after an error.
 */

// A start that fails ends: exit 1 with the reason, no process, both ports free.
// It once printed its error and stayed, answering `starting` for ever, and every
// command that asked the port waited with it.

"use strict";

const { describe, test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { spawn } = require("node:child_process");

const reviewFiles = require("../../src/service/review_files.js");
const service = require("../../src/service/index.js");
const { freePort, portInUse } = require("../helpers/free_port.js");
const { tempRoot, sitesWorld } = require("../helpers/sites_world.js");

const BIN = path.join(__dirname, "..", "..", "bin", "lahe.js");
const PRELOAD = path.join(__dirname, "..", "helpers", "cli_preload.js");
const LIMIT_MS = 30000;

/** `lahe serve` until it exits by itself, or until the limit, which is the hang. */
async function serve(dir, extra, env) {
  const port = await freePort();
  const pagesPort = await freePort();
  const child = spawn(process.execPath, [BIN, "serve", "--port", String(port), "--state-dir", dir].concat(extra || []), {
    env: Object.assign({}, process.env, { LAHE_PAGES_PORT: String(pagesPort) }, env || {}),
    stdio: ["ignore", "ignore", "pipe"],
    timeout: LIMIT_MS,
    killSignal: "SIGKILL"
  });
  let stderr = "";
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  const ended = await new Promise((resolve) => child.on("close", (code, signal) => resolve({ code, signal })));
  return Object.assign(ended, { stderr, port, pagesPort });
}

async function assertEnded(out, reason) {
  assert.equal(out.signal, null, "it ended by itself, and was not killed at the limit\n" + out.stderr);
  assert.equal(out.code, 1, out.stderr);
  assert.match(out.stderr, reason);
  assert.equal(await portInUse(out.port), false, "the API port is free");
  assert.equal(await portInUse(out.pagesPort), false, "the pages port is free");
}

describe("lahe serve that cannot start exits 1 and leaves nothing", { concurrency: true }, () => {
  test("with the layer's built file missing", async () => {
    const dir = path.join(tempRoot("lahe-failed-start-"), "state");
    const out = await serve(dir, [], { NODE_OPTIONS: "--require " + PRELOAD, LAHE_TEST_LAYER_FILE: "dist/not-built.js" });
    await assertEnded(out, /the built library is missing \(.*not-built\.js\).*npm run build:layer/);
    assert.equal(fs.existsSync(path.join(dir, "service.json")), false);
  });

  test("with the layer missing and the port taken, it says the layer: no port was asked for", async (t) => {
    const holder = net.createServer((socket) => socket.destroy());
    t.after(() => new Promise((resolve) => holder.close(resolve)));
    await new Promise((resolve) => holder.listen(0, "127.0.0.1", resolve));
    const env = { NODE_OPTIONS: "--require " + PRELOAD, LAHE_TEST_LAYER_FILE: "dist/not-built.js" };
    // The last --port wins.
    const out = await serve(path.join(tempRoot("lahe-failed-start-"), "state"), ["--port", String(holder.address().port)], env);
    await assertEnded(out, /the built library is missing/);
  });

  test("with a review it was told to open that cannot be made", async () => {
    const dir = path.join(tempRoot("lahe-failed-start-"), "state");
    fs.mkdirSync(path.join(dir, "reviews"), { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(dir, "reviews", "r_file"), "a file where the review's folder goes");
    await assertEnded(await serve(dir, ["--review", "r_file"]), /lahe serve: .*r_file/);
  });
});

test("a start that fails at its last step frees its ports and lets go of the state folder", async (t) => {
  const root = tempRoot("lahe-failed-start-");
  const dir = path.join(root, "state");
  const port = await freePort();
  const pagesPort = await freePort();
  const options = { port, pagesPort, stateDir: dir, sitesHome: root, quiet: true };
  const broken = () => { throw new Error("no timer today"); };
  await assert.rejects(service.serve(Object.assign({ schedule: broken }, options)), /no timer today/);
  assert.equal(await portInUse(port), false);
  assert.equal(await portInUse(pagesPort), false);
  assert.equal(reviewFiles.isHeld(dir), false);

  const helper = await service.serve(options);
  t.after(() => helper.close());
  assert.equal((await service.probeHealth("127.0.0.1", port)).ok, true, "the next start on the same folder and ports works");
});

test("a second start on a running helper's folder and port does not make the first let go", async (t) => {
  const w = await sitesWorld(t);
  await assert.rejects(
    service.serve({ port: w.helper.port, pagesPort: 0, stateDir: w.state, sitesHome: w.home, quiet: true }),
    { code: "EADDRINUSE" }
  );
  assert.equal(reviewFiles.isHeld(w.state), true);
  assert.equal((await service.probeHealth("127.0.0.1", w.helper.port)).ok, true);
});
