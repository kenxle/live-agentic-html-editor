/*
read-when: Testing what a lahe command does when one request to a live helper is dropped, stalls or fails.
*/

// A loopback port that passes requests through to a real helper, and breaks
// the ones a rule names. A command pointed at it with --port meets a live
// helper whose answers go missing, which is what a loaded machine looks like
// from the command's side.

"use strict";

const http = require("node:http");

const { freePort } = require("./free_port.js");

/**
 * How a matched request is broken:
 *   drop    the connection is reset and the helper never sees the request
 *   lose    the helper answers, and the connection is reset before the answer
 *           reaches the command
 *   stall   nothing is ever sent back
 *   a number, that status with a small JSON body
 *   pass    not broken: the rule is there for its hooks
 */

/**
 * @param {object} t the node:test context, for teardown
 * @param {number} helperPort where the real helper listens
 * @param {{method: string, path: string, how: string|number, times?: number,
 *   before?: function(): void, after?: function(): void}[]} rules
 *   `path` is matched without its query; `times` is how many requests a rule
 *   breaks before it lets the rest through (default: every one). `before` and
 *   `after` run around the helper's own handling of a matched request
 * @returns {Promise<{port: number, seen: function(string, string): number}>}
 */
async function breakingProxy(t, helperPort, rules) {
  const left = rules.map((rule) => (rule.times === undefined ? Infinity : rule.times));
  const seen = [];

  function forward(req, body, answer) {
    const out = http.request(
      { host: "127.0.0.1", port: helperPort, method: req.method, path: req.url, headers: req.headers, agent: false },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => answer(res, Buffer.concat(chunks)));
      }
    );
    out.on("error", () => req.socket.destroy());
    out.end(body);
  }

  const server = http.createServer((req, res) => {
    const pathname = req.url.split("?")[0];
    seen.push(req.method + " " + pathname);
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const at = rules.findIndex((rule, i) => rule.method === req.method && rule.path === pathname && left[i] > 0);
      const rule = at === -1 ? {} : rules[at];
      const how = rule.how;
      if (at !== -1) left[at] -= 1;
      if (how === "drop") return req.socket.resetAndDestroy();
      if (how === "stall") return undefined;
      if (typeof how === "number") {
        res.writeHead(how, { "content-type": "application/json" });
        return res.end(JSON.stringify({ ok: false, error: { code: "TEST_BROKEN", detail: "broken on purpose" } }));
      }
      if (rule.before) rule.before();
      return forward(req, Buffer.concat(chunks), (answer, body) => {
        if (rule.after) rule.after();
        if (how === "lose") return req.socket.resetAndDestroy();
        res.writeHead(answer.statusCode, answer.headers);
        return res.end(body);
      });
    });
  });
  const port = await freePort();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  t.after(() => new Promise((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  }));
  return { port, seen: (method, path) => seen.filter((entry) => entry === method + " " + path).length };
}

module.exports = { breakingProxy };
