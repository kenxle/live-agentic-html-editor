/*
 * read-when: A test of what lahe status prints of a page's text fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { excerpt, labelOf } from "../../../../src/cli/status/status-text.ts";

test("text of a page can neither steer the terminal nor begin a line of its own", () => {
  const steering = "\u001b]0;title\u0007\u001b[2J\u009b1m";
  const said = [
    excerpt({ quote: "words " + steering }),
    excerpt({ note: "a\nlibrary request r1 " + steering }),
    excerpt({ kind: "choice", choice: { group: "g\nx" + steering, answer: "a\ny" } }),
    labelOf({ path: "/a\nlibrary request cq_1\r\n  answer it: x" + steering, key: "k" })
  ];
  for (const line of said) assert.doesNotMatch(line, /\p{Cc}/u, JSON.stringify(line));
  assert.match(String(said[0]), /words/);
});
