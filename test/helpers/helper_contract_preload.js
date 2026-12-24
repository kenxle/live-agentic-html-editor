/*
read-when: Changing the helper contract CLI test, which preloads this to fake an older or newer helper.
*/

// Preloaded into a `lahe` CLI process (node --require) by
// test/unit/helper_contract_cli.test.js.
//
// The CLI reads the running helper's service_contract from its health answer.
// To test what the CLI DOES about an older or newer helper without keeping a
// second checkout of the tool around, this changes the contract in each answer
// to `health` as it reaches the command, to one behind (or ahead) of the CLI's
// own SERVICE_CONTRACT. The process identity checks, the verdict and the
// restart itself are all real.
//
// LAHE_TEST_HELPER_CONTRACT_SKEW is -1 (older) or 1 (newer).

"use strict";

const http = require("node:http");
const path = require("node:path");
const { Readable } = require("node:stream");

const protocol = Object.assign({}, require(path.join(__dirname, "..", "..", "src", "contract", "service-contract.ts")), require(path.join(__dirname, "..", "..", "src", "contract", "routes.ts")));
const skew = Number(process.env.LAHE_TEST_HELPER_CONTRACT_SKEW || 0);
const request = http.request;

function skewed(text) {
  return JSON.stringify(Object.assign(JSON.parse(text), { service_contract: protocol.SERVICE_CONTRACT + skew }));
}

http.request = function (options, answered) {
  if (options.path !== protocol.route("health").path) return request(options, answered);
  return request(options, (res) => {
    const chunks = [];
    res.on("data", (chunk) => chunks.push(chunk));
    res.on("end", () => {
      const body = Buffer.from(skewed(Buffer.concat(chunks).toString("utf8")));
      answered(Object.assign(Readable.from([body]), { statusCode: res.statusCode }));
    });
  });
};
