/*
 * read-when: Changing src/server/store/window-table.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { LIVE_WINDOW_MS, liveReviewerSentence, readLiveHolders, readTable, writeTable } from "../../../../src/server/store/window-table.ts";
import type { TableEntry } from "../../../../src/server/store/window-table.ts";

const AT = Date.parse("2026-09-11T03:30:00.000Z");

function folder(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-table-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

function entry(lastSeen: number, stalledMs = 0): TableEntry {
  return {
    stalledMs,
    holder: {
      window_id: "win-a",
      session_secret: "secret",
      since: new Date(lastSeen).toISOString(),
      since_ms: lastSeen,
      last_seen: lastSeen,
      quiet: false,
      deposed_secret: null,
      unconfirmed: false,
      claim_nonce: "kept only while unconfirmed"
    }
  };
}

test("readLiveHolders answers off the file, so it works while the helper is not answering at all", (t) => {
  const dir = folder(t);
  writeTable(dir, new Map([["rwindow5", entry(AT)]]), AT);
  const live = readLiveHolders(dir, LIVE_WINDOW_MS, AT + 30000);
  assert.deepEqual(live, [{ review: "rwindow5", quiet_ms: 30000 }]);
  assert.deepEqual(readLiveHolders(dir, LIVE_WINDOW_MS, AT + LIVE_WINDOW_MS + 1000), []);
  const sentence = liveReviewerSentence(live);
  assert.match(sentence, /rwindow5/);
  assert.match(sentence, /30s ago/);
  assert.match(sentence, /lahe serve --restart/);
  assert.match(liveReviewerSentence(live, { forced: true }), /Replacing the helper anyway/);
  assert.equal(liveReviewerSentence([]), "");
});

test("the table's bytes, and what reading it gives back", (t) => {
  const dir = folder(t);
  writeTable(dir, new Map([["r1", entry(AT)]]), AT + 5);
  const text = fs.readFileSync(path.join(dir, "windows.json"), "utf8");
  assert.ok(text.startsWith('{\n  "version": 1,\n  "saved_at": "2026-09-11T03:30:00.005Z",\n  "sessions": {\n    "r1": {\n      "window_id": "win-a",'));
  assert.ok(text.endsWith('"claim_nonce": null\n    }\n  }\n}\n'), "no stalled_ms when nothing stood still, and no tag once proven");
  const table = readTable(dir);
  assert.equal(table.savedAt, AT + 5);
  assert.equal(table.holders.get("r1")?.holder.session_secret, "secret");
  writeTable(dir, new Map([["r1", entry(AT, 31000)]]), AT);
  assert.equal(readTable(dir).holders.get("r1")?.stalledMs, 31000);
});

test("a missing, damaged or half-made table is an empty one, and bad entries are left out", (t) => {
  const dir = folder(t);
  assert.equal(readTable(dir).holders.size, 0);
  for (const text of ["{", "null", "[]", '{"sessions":[]}', '{"sessions":{"r1":null,"../x":{"session_secret":"s","last_seen":1},"r2":{"last_seen":1},"r3":{"session_secret":"s"}}}']) {
    fs.writeFileSync(path.join(dir, "windows.json"), text);
    assert.equal(readTable(dir).holders.size, 0, text);
  }
});
