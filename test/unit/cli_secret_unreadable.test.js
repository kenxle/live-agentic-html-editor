// read-when: Changing what the helper does when it cannot read the CLI secret file, or when this test fails.

// A secret that is there and cannot be read is kept, not replaced: the commands
// and the menu bar app still hold the old one. The helper says so, and reads the
// file again at each request until it gets a value.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const sitesModule = require("../../src/service/sites.js");
const protocol = require("../../src/shared/protocol.js");
const { sitesWorld, tempRoot, writeFile, raw } = require("../helpers/sites_world.js");

test("a CLI secret that cannot be read at start is kept, said once, and used as soon as it reads", async (t) => {
  const secret = "ab".repeat(32);
  const state = path.join(tempRoot("lahe-secret-state-"), "state");
  fs.mkdirSync(state, { mode: 0o700 });
  const file = sitesModule.secretPath(state);
  fs.writeFileSync(file, secret + "\n", { mode: 0o600 });
  let readable = false;
  const read = fs.readFileSync;
  t.mock.method(fs, "readFileSync", (target, options) => {
    if (!readable && target === file) throw Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
    return read(target, options);
  });

  const w = await sitesWorld(t, { helper: { stateDir: state } });
  const log = read(path.join(state, "helper.log"), "utf8");
  assert.equal(
    log.split("the CLI secret in " + file + " cannot be read, so lahe commands are refused until it can").length,
    2,
    log
  );
  assert.equal(read(file, "utf8"), secret + "\n", "it was not replaced");

  const folder = path.join(w.home, "ws", "repo");
  const page = writeFile(folder, "page.html", "<p>x</p>");
  const review = w.helper.reviews.create({ target_path: page, agent_session_id: "s1" });
  const bind = () =>
    raw(w.helper.port, {
      method: "POST",
      path: protocol.route("site.bind").path,
      headers: {
        host: "127.0.0.1:" + w.helper.port,
        "content-type": "application/json",
        "x-lahe-client": "cli",
        "x-lahe-cli-secret": secret
      },
      body: { review: review.id, root: folder, mode: "folder", entry: "page.html" }
    });
  assert.equal((await bind()).status, 401);
  readable = true;
  assert.equal((await bind()).status, 200);
});
