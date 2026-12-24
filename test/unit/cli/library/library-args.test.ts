/*
 * read-when: Changing src/cli/library/library-args.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { parseLibrary } from "../../../../src/cli/library/library-args.ts";

function refusal(...argv: string[]): string {
  const parsed = parseLibrary(argv);
  assert.equal(parsed.state, "bad", JSON.stringify(parsed));
  assert.match(parsed.message, /\n\nusage: lahe library /);
  return parsed.message;
}

test("lahe library", () => {
  assert.deepEqual(parseLibrary([]), { state: "ok", args: { action: "print", session: null, name: null, json: false, port: null, stateDir: null } });
  assert.deepEqual(parseLibrary(["--session", "s_a", "--name", "n", "--json", "--port", "7000", "--state-dir", "/s"]), {
    state: "ok",
    args: { action: "print", session: "s_a", name: "n", json: true, port: 7000, stateDir: "/s" }
  });
  assert.match(refusal("--session", "../x"), /^--session must be a safe id: /);
  assert.match(refusal("--port", "nope"), /^--port takes a port number\n/);
  assert.match(refusal("--text", "x"), /^unknown option "--text"\n/);
  assert.match(refusal("--bogus", "--help"), /^unknown option/);
  assert.deepEqual(parseLibrary(["--help", "--bogus"]), { state: "help" });
});

test("serve needs a request id and --session", () => {
  assert.match(refusal("serve"), /^serve needs the request id: lahe library serve <request-id> --session <id>\n/);
  assert.match(refusal("serve", "cq_x"), /^serve needs --session <id>, your own session\n/);
  assert.match(refusal("serve", "../x", "--session", "s_a"), /^the request id must be a safe id: /);
  assert.match(refusal("serve", "cq_x", "--session", "s_a", "--json"), /^unknown option "--json"\n/);
  assert.deepEqual(parseLibrary(["serve", "cq_x", "--session", "s_agent"]), {
    state: "ok",
    args: { action: "serve", request: "cq_x", session: "s_agent", port: null, stateDir: null }
  });
});

test("answer needs all four", () => {
  const start = ["answer", "cq_x", "--session", "s_a"] as const;
  assert.match(refusal("answer", "--session", "s_a"), /^answer needs the request id/);
  assert.match(refusal("answer", "cq_x"), /^answer needs --session <id>/);
  assert.match(refusal(...start), /^answer needs --status done\|refused\n/);
  assert.match(refusal(...start, "--status", "maybe"), /^answer needs --status done\|refused\n/);
  assert.match(refusal(...start, "--status", "done"), /^answer needs --text "\.\.\."/);
  assert.deepEqual(parseLibrary([...start, "--status", "done", "--text", ""]), {
    state: "ok",
    args: { action: "answer", request: "cq_x", session: "s_a", status: "done", text: "", stateDir: null }
  });
});
