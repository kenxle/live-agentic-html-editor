/*
read-when: A test that starts or stops a server the way a lahe command does, in this process.
*/

"use strict";

const { ensureServer } = require("../../src/cli/server/ensure-server.ts");
const { stopServer } = require("../../src/cli/server/stop-server.ts");

/** What ensureServer answers. Throws its sentence when it failed, so onFreePort can try another port. */
async function startOwnServer(dir, port, options) {
  const ensured = await ensureServer(dir, port, options);
  if (ensured.state === "failed") throw new Error(ensured.why);
  return ensured;
}

/** Stops the server this state folder names, if one runs. Throws when it was left running. */
async function stopOwnServer(dir) {
  const stopped = await stopServer(dir, "the test is over");
  if (stopped.state !== "stopped" && stopped.state !== "none") {
    throw new Error("the server was not stopped: " + stopped.state + (stopped.why ? ", " + stopped.why : ""));
  }
}

module.exports = { startOwnServer, stopOwnServer };
