// read-when: Changing the address `lahe library` prints for the Library, or when its tests fail.

// `lahe library` prints the Library's own address (stable addresses, Tasks 4.2
// and 4.3): its name, at the port the helper has proved, as service.json
// reports it. 80 once the port-80 forward is checked, else the pages port. The
// same port `lahe review` prints for a page (src/service/addresses.js).
//
// The helper runs on free ports and a temp state folder (never 7817 or 1483),
// and is stopped by the pids its own state folder records.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const protocol = Object.assign({}, require("../../src/contract/routes.ts"), require("../../src/contract/agent-commands.ts"));
const stateDir = require("../../src/server/store/state-dir.ts");
const agentSessions = require("../../src/server/sessions/agent-sessions.ts");
const { startOwnServer, stopOwnServer } = require("../helpers/own_server.js");
const library = require("../../src/cli/commands/library.ts");
const { onFreePort } = require("../helpers/free_port.js");
const { raw } = require("../helpers/sites_world.js");

async function run(argv) {
  const stdout = [];
  const stderr = [];
  const code = await library.run(argv, { stdout: (t) => stdout.push(t), stderr: (t) => stderr.push(t) });
  return { code, stdout: stdout.join(""), stderr: stderr.join("") };
}

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "lahe-library-sites-"));
}

test("lahe library prints the Library's address at the pages port, and that address loads", async (t) => {
  const dir = tempDir();
  agentSessions.createStore({ dir }).create({ id: "s_agent", name: "document index" });
  const prior = process.env.LAHE_PAGES_PORT;
  process.env.LAHE_PAGES_PORT = "0";
  t.after(() => {
    if (prior === undefined) delete process.env.LAHE_PAGES_PORT;
    else process.env.LAHE_PAGES_PORT = prior;
  });
  t.after(async () => { await stopOwnServer(dir); });
  const { port } = await onFreePort((p) => startOwnServer(dir, p));
  const ready = JSON.parse(fs.readFileSync(stateDir.readyPath(dir), "utf8"));
  const pagesPort = ready.pages.port;
  assert.ok(Number.isInteger(pagesPort) && pagesPort !== port && pagesPort !== 1483);
  assert.equal(ready.pages.printed_port, pagesPort, "no forward is set up here, so the pages port is the printed one");

  const out = await run(["--session", "s_agent", "--state-dir", dir, "--port", String(port), "--json"]);
  assert.equal(out.code, protocol.CLI_EXIT.OK, out.stderr);
  assert.equal(JSON.parse(out.stdout.trim()).url, "http://library.lahe.localhost:" + pagesPort + protocol.CATALOG_PAGE_PATH);

  const text = await run(["--session", "s_agent", "--state-dir", dir, "--port", String(port)]);
  assert.match(text.stdout, new RegExp("Library\\s+http://library\\.lahe\\.localhost:" + pagesPort + "/catalog"));
  assert.match(text.stdout, new RegExp("open it\\s+open http://library\\.lahe\\.localhost:" + pagesPort + "/catalog"));

  const page = await raw(pagesPort, {
    path: protocol.CATALOG_PAGE_PATH,
    headers: { host: "library.lahe.localhost:" + pagesPort, "sec-fetch-site": "none" }
  });
  assert.equal(page.status, 200, "the printed address is one the helper answers");
});
