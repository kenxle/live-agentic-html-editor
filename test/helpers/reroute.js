/*
read-when: Testing a lahe command whose connections to the helper go through a port that breaks them.
*/

// Loaded into a command with --require. A connection to the first port of
// LAHE_TEST_REROUTE goes to the second one. The command asks the helper on the
// helper's own port, as it must: it hands a token only to the port that
// service.json names (src/cli/server/ask-ours.ts).

"use strict";

const net = require("node:net");

const [from, to] = String(process.env.LAHE_TEST_REROUTE).split(":").map(Number);
const connect = net.Socket.prototype.connect;

net.Socket.prototype.connect = function (...args) {
  const options = Array.isArray(args[0]) ? args[0][0] : args[0];
  if (options && typeof options === "object" && Number(options.port) === from) options.port = to;
  return connect.apply(this, args);
};
