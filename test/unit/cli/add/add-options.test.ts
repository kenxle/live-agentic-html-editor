/*
 * read-when: Changing src/cli/add/add-options.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { parseAdd, USAGE } from "../../../../src/cli/add/add-options.ts";
import type { AddOptions } from "../../../../src/cli/add/add-options.ts";

const PLAIN: AddOptions = {
  target: "page.html", isNew: false, adopt: false, remove: false, only: false, origins: [], source: null, review: null, session: null, port: null, stateDir: null
};

function options(...argv: string[]): AddOptions {
  const parsed = parseAdd(argv);
  assert.equal(parsed.state, "ok", JSON.stringify(parsed));
  return parsed.options;
}

function refusal(...argv: string[]): string {
  const parsed = parseAdd(argv);
  assert.equal(parsed.state, "bad", JSON.stringify(parsed));
  return parsed.message;
}

describe("the options of lahe add", () => {
  test("--only is off unless it is asked for", () => {
    assert.deepEqual(options("page.html"), PLAIN);
    assert.deepEqual(options("page.html", "--only"), { ...PLAIN, only: true });
    assert.match(USAGE, /--only/, "a flag nobody can discover is a flag nobody uses");
  });

  test("a value stands after its option or behind an equals sign", () => {
    const wanted = { ...PLAIN, origins: ["http://a", "http://b"], source: "a=b.md", port: 7000, stateDir: "/s", session: "s_a", review: "r_a", adopt: true };
    assert.deepEqual(
      options("--origin", "http://a", "--origin=http://b", "--source=a=b.md", "--port=7000", "--state-dir", "/s", "--session=s_a", "--review", "r_a", "--adopt", "page.html"),
      wanted
    );
  });

  test("help wins over what stands behind it", () => {
    assert.deepEqual(parseAdd(["page.html", "--help", "--nope"]), { state: "help" });
    assert.deepEqual(parseAdd(["-h"]), { state: "help" });
  });

  test("the three flags that only lahe review passed are unknown options", () => {
    for (const flag of ["--under-review", "--served-by-helper", "--notes"]) {
      assert.ok(refusal("page.html", flag).startsWith("unknown option " + flag + "\n\nusage: lahe add"));
    }
  });

  test("what is refused, and how it is said", () => {
    assert.match(refusal(), /^add needs something to add the library to\.\n\nusage/);
    assert.match(refusal("a", "b"), /^add takes one target, and it was given two: a and b\n/);
    assert.match(refusal("a", "--review"), /^--review takes a value\n/);
    for (const port of ["0", "65536", "x", "1.5"]) assert.equal(refusal("a", "--port", port), "--port takes a port number");
    assert.match(refusal("a", "--review", "../x"), /^--review must be a review id: /);
    assert.match(refusal("a", "--session", "../x"), /^--session must be an agent session id: /);
    assert.match(refusal("a", "--adopt", "--review", "r_a"), /^--adopt takes a review from before sessions/);
    assert.match(refusal("a", "--new", "--review", "r_a"), /pick one\.\n/);
  });
});
