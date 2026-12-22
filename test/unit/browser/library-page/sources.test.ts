/*
 * read-when: Adding a way for text to reach the Library page, or when this test fails.
 */

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const FOLDER = join(import.meta.dirname, "..", "..", "..", "..", "src", "browser", "library-page");
const SINKS = ["innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "createContextualFragment", "DOMParser", "setHTMLUnsafe", "srcdoc"];

test("no Library page source names a way to turn text into markup", () => {
  const files = readdirSync(FOLDER).filter((name) => name.endsWith(".ts"));
  assert.ok(files.includes("main.ts") && files.includes("draw-row.ts"), files.join(","));
  for (const file of files) {
    const source = readFileSync(join(FOLDER, file), "utf8");
    for (const sink of SINKS) assert.equal(source.includes(sink), false, file + " names " + sink);
  }
});
