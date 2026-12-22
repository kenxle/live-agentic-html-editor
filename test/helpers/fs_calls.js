/*
read-when: Writing a test that pins how many file system calls a piece of helper work makes, or how much it does before it lets other requests in.
*/

"use strict";

const fs = require("node:fs");

const CALLS = ["readFileSync", "statSync", "lstatSync", "existsSync", "readdirSync", "openSync", "readSync", "readlinkSync"];

/**
 * Run `work` and count its synchronous file system calls.
 *
 * @returns {Promise<{result: *, calls: number, longestTurn: number}>} `longestTurn`
 *   is the most calls made in one turn of the event loop: what another request
 *   waits behind
 */
async function countFsCalls(work) {
  let calls = 0;
  let turnStart = 0;
  let longestTurn = 0;
  let watching = true;
  const kept = {};
  CALLS.forEach((name) => {
    kept[name] = fs[name];
    fs[name] = function () { calls += 1; return kept[name].apply(fs, arguments); };
  });
  const native = fs.realpathSync.native;
  fs.realpathSync.native = function () { calls += 1; return native.apply(this, arguments); };
  const tick = () => {
    longestTurn = Math.max(longestTurn, calls - turnStart);
    turnStart = calls;
    if (watching) setImmediate(tick);
  };
  setImmediate(tick);
  try {
    const result = await work();
    return { result, calls, longestTurn: Math.max(longestTurn, calls - turnStart) };
  } finally {
    watching = false;
    CALLS.forEach((name) => { fs[name] = kept[name]; });
    fs.realpathSync.native = native;
  }
}

module.exports = { countFsCalls };
