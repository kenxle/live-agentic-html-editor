/*
 * read-when: Changing what a lahe command says when service.json is torn or missing beside a running helper.
 */

// The helper that answers says that it is this state folder's, so a command
// must not say that it is somebody else's and that the port should be freed.
// The file is written again by the helper itself, and then the command works.

"use strict";

const { describe, test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawn, execFile } = require("node:child_process");

const { onFreePort, ownHelper } = require("../helpers/free_port.js");
const { pollUntil } = require("../helpers/poll.js");
const { tempRoot, writeFile } = require("../helpers/sites_world.js");
const { stopTempHelpers } = require("../helpers/temp_helpers.js");

const BIN = path.join(__dirname, "..", "..", "bin", "lahe.js");
const ENV = Object.assign({}, process.env, { LAHE_PAGES_PORT: "0" });
const SAID = "service.json could not be read; the helper writes it again within 15 seconds, so run the same command again\n";

function lahe(args) {
  return new Promise((resolve) => {
    execFile(process.execPath, [BIN].concat(args), { env: ENV, encoding: "utf8", timeout: 60000 },
      (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stdout, stderr }));
  });
}

describe("service.json cannot be read, and the helper runs", { concurrency: 2 }, () => {
  [["torn", (file) => fs.writeFileSync(file, '{"port": 78')], ["missing", (file) => fs.unlinkSync(file)]].forEach(([how, damage]) => {
    test(how + ": lahe add and serve --restart say so, and both work once it is written again", async (t) => {
      const root = tempRoot("lahe-torn-");
      const dir = path.join(root, "state");
      const page = writeFile(root, "docs/report.html", "<!doctype html><html><body><p>One.</p></body></html>\n");
      const { port } = await onFreePort(async (free) => {
        spawn(process.execPath, [BIN, "serve", "--port", String(free), "--state-dir", dir], { detached: true, stdio: "ignore", env: ENV }).unref();
        await pollUntil(() => ownHelper(dir, free), { timeoutMs: 20000, message: "the helper to answer" });
      });
      const file = path.join(dir, "service.json");
      const ready = fs.readFileSync(file, "utf8");
      const { pid } = JSON.parse(ready);
      t.after(async () => {
        if (!fs.existsSync(file)) fs.writeFileSync(file, ready);
        await stopTempHelpers(dir);
      });
      const where = ["--port", String(port), "--state-dir", dir];
      damage(file);
      const [add, restart] = [await lahe(["add", page].concat(where)), await lahe(["serve", "--restart"].concat(where))];
      assert.deepEqual([add.code, add.stderr], [1, "lahe add: " + SAID]);
      assert.deepEqual([restart.code, restart.stderr], [1, "lahe serve: " + SAID]);
      await pollUntil(() => ownHelper(dir, port), { timeoutMs: 60000, message: "the helper to write the file again" });
      assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).pid, pid, "the same helper");
      const again = await lahe(["add", page].concat(where));
      assert.equal(again.code, 0, again.stderr);
    });
  });
});
