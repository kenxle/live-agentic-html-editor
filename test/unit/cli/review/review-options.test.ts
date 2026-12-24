/*
 * read-when: Changing src/cli/review/review-options.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { parseReview, parseWrite, REVIEW_USAGE } from "../../../../src/cli/review/review-options.ts";

describe("lahe review", () => {
  test("--name and --new-session are its own, and the rest goes to add's options", () => {
    const parsed = parseReview(["page.html", "--name", "lahe updates 9/16", "--new-session", "--only"]);
    assert.equal(parsed.state, "ok");
    const { target, name, newSession, only } = parsed.options;
    assert.deepEqual({ target, name, newSession, only }, { target: "page.html", name: "lahe updates 9/16", newSession: true, only: true });
    const plain = parseReview(["page.html"]);
    assert.equal(plain.state === "ok" && plain.options.name, null);
    const cleared = parseReview(["page.html", "--name", ""]);
    assert.equal(cleared.state === "ok" && cleared.options.name, "", "an empty name clears the old one");
    assert.match(REVIEW_USAGE, /--name/);
  });

  test("what is refused", () => {
    assert.deepEqual(parseReview(["page.html", "--name"]), { state: "bad", message: "--name needs a value" });
    const unknown = parseReview(["page.html", "--nope"]);
    assert.match(unknown.state === "bad" ? unknown.message : "", /^unknown option --nope\n/);
    assert.deepEqual(parseReview(["--nope", "-h"]), { state: "help" });
  });
});

describe("lahe write", () => {
  test("takes one file and four options, and hands them on as they are", () => {
    assert.deepEqual(parseWrite(["--port", "1", "notes.md", "--name", "n"]), { state: "ok", target: "notes.md", rest: ["--port", "1", "--name", "n"] });
    assert.deepEqual(parseWrite(["-h"]), { state: "help" });
    const refusals: readonly (readonly [readonly string[], RegExp])[] = [
      [[], /^name the Markdown file to write in\n/],
      [["a.md", "b.md"], /^one file at a time; got "a.md" and "b.md"\n/],
      [["a.md", "--only"], /^unknown option "--only"\n/],
      [["a.md", "--port"], /^--port needs a value\n/]
    ];
    for (const [argv, words] of refusals) {
      const parsed = parseWrite(argv);
      assert.match(parsed.state === "bad" ? parsed.message : "", words);
    }
  });
});
