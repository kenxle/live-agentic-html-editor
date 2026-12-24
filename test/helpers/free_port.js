/*
read-when: A test that starts a helper on its own port, or a start fails because the port was taken.
*/

// A free loopback port for a helper a test starts on its own port, and one
// retry when something else took it first.
//
// freePort() used to ask the OS for a port and let it go again. The OS gives the
// same ports to every connection any program opens, so another test could hold
// it before the helper did. Now it picks one at random below the ports the OS
// hands out (32768 and up on Linux, 49152 and up on macOS and Windows), and
// checks that nothing listens there. Two tests can still pick one port in the
// same moment. That is a race in the harness, not a product bug, so a start that
// fails while the port is held by someone else is tried once more on a new
// port. A start that fails with the port still free is a real failure and is
// thrown as it is.

"use strict";

const dgram = require("node:dgram");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const protocol = require("../../src/contract/helper-address.ts");
const service = require("../../src/server/main.ts");

const FIRST_PORT = 20000;
const LAST_PORT = 31999;

const anyPort = () => FIRST_PORT + Math.floor(Math.random() * (LAST_PORT - FIRST_PORT + 1));

function freePort(pick = anyPort) {
  return firstUnused(portInUse, pick);
}

/** The same for a UDP port, which a test gives the helper's name server. */
function freeUdpPort(pick = anyPort) {
  return firstUnused(udpPortInUse, pick);
}

async function firstUnused(inUse, pick) {
  for (;;) {
    const port = pick();
    if (!(await inUse(port))) return port;
  }
}

function udpPortInUse(port) {
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket("udp4");
    socket.once("error", (err) => {
      socket.close();
      if (err && err.code === "EADDRINUSE") resolve(true);
      else reject(err);
    });
    socket.bind(port, "127.0.0.1", () => socket.close(() => resolve(false)));
  });
}

/** Is something listening on this loopback port now? True on EADDRINUSE. */
function portInUse(port) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", (err) => {
      if (err && err.code === "EADDRINUSE") resolve(true);
      else reject(err);
    });
    server.listen(port, "127.0.0.1", () => server.close(() => resolve(false)));
  });
}

/**
 * Run `start(port)` on a free port. If it fails and the port turns out to be
 * held (EADDRINUSE on a bind), run it once more on a new free port.
 *
 * `start` throws, or returns a result that `failed(result)` calls a failure.
 *
 * @returns {Promise<{port: number, result: *}>}
 */
async function onFreePort(start, failed) {
  const isFailure = typeof failed === "function" ? failed : () => false;
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const port = await freePort();
    if (port === protocol.DEFAULT_PORT) throw new Error("the free port came back as the product's own port");
    let result;
    try {
      result = await start(port);
      if (!isFailure(result)) return { port, result };
      lastError = new Error("start on port " + port + " failed: " + JSON.stringify(result));
    } catch (err) {
      lastError = err;
    }
    if (!(await portInUse(port))) break;
  }
  throw lastError;
}

/**
 * The health of the helper that runs on this state folder and port, or null.
 *
 * Two tests can pick one port. The helper of the other one then answers for a
 * moment, and a test that takes the first answer goes on with a folder no
 * helper has written to. service.json in the test's own folder says whose
 * answer it is.
 */
async function ownHelper(dir, port) {
  let ready;
  try {
    ready = JSON.parse(fs.readFileSync(path.join(dir, "service.json"), "utf8"));
  } catch (err) {
    return null;
  }
  const live = ready.port === port ? await service.probeHealth("127.0.0.1", port) : null;
  return live && live.started_at === ready.started_at ? live : null;
}

module.exports = { freePort, freeUdpPort, portInUse, onFreePort, ownHelper };
