// read-when: Changing the scrubbed log fixtures or scripts/scrub-log-fixtures.js, or when these tests fail.

// The log fixtures are real in shape and fake in content. They stay in
// JavaScript because the scrub script is. The fold and projection proofs that
// run on them are in test/unit/server/store/review-projection.test.ts.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const protocol = require("../../src/shared/protocol.js");
const scrub = require("../../scripts/scrub-log-fixtures.js");

const FIXTURE_DIR = path.join(__dirname, "..", "fixtures", "logs");

const FIXTURES = [
  { file: "r9de3b2a18cd4.events.jsonl", why: "the largest log under 20 MB" },
  { file: "r9dcf69be6afc.events.jsonl", why: "the most replies and the most rewording" },
  { file: "ra34b8e0e4d5a.events.jsonl", why: "60 replies in a short log, and a delete" },
  { file: "r0fce850a67da.events.jsonl", why: "carries an item.reopened" },
  { file: "r28b63eabad87.events.jsonl", why: "tiny, and carries review.archived" }
];

const SHAPE = JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, "shape.json"), "utf8"));

// Parsing a 19 MB log is the expensive part, so each fixture is read once.
const parsedCache = Object.create(null);

function eventsOf(file) {
  if (parsedCache[file]) return parsedCache[file];
  const out = [];
  fs.readFileSync(path.join(FIXTURE_DIR, file), "utf8")
    .split("\n")
    .forEach((line) => {
      if (!line) return;
      const parsed = protocol.parseEventLine(line);
      if (parsed.ok) out.push(parsed.event);
    });
  parsedCache[file] = out;
  return out;
}

// ---------------------------------------------------------------------------
// The fixtures are real in shape
// ---------------------------------------------------------------------------
//
// Everything above is only worth running if the scrub left the log folding the
// way the real one did. shape.json was written by
// scripts/scrub-log-fixtures.js, which computes the same census over the real
// log AND over its scrubbed copy and refuses to finish if the two differ. This
// test is the other half: the committed fixtures still match what was recorded,
// so a later edit to a fixture cannot quietly drop a branch.

test("the scrubbed fixtures still fold every branch the real logs did", () => {
  assert.equal(SHAPE.logs.length, FIXTURES.length);
  SHAPE.logs.forEach((entry) => {
    const events = eventsOf(entry.file);
    assert.deepEqual(
      scrub.shapeOf(events),
      entry.shape,
      entry.file + " no longer has the event counts, revisions and array lengths it was recorded with"
    );
    // Said again in the plain terms the brief uses, so a reader does not have
    // to decode a deep-equal failure to know what was lost.
    assert.equal(events.length, entry.shape.events, entry.file + ": event count");
    assert.equal(
      Object.keys(scrub.shapeOf(events).event_types).length,
      Object.keys(entry.shape.event_types).length,
      entry.file + ": the set of event types"
    );
  });

  const totals = SHAPE.logs.reduce(
    (out, entry) => ({
      replies: out.replies + entry.shape.replies_folded,
      reworded: out.reworded + entry.shape.items_past_rev_1,
      items: out.items + entry.shape.items
    }),
    { replies: 0, reworded: 0, items: 0 }
  );
  assert.equal(totals.replies > 200, true, "the set really does carry folded replies");
  assert.equal(totals.reworded > 10, true, "and items the reviewer reworded after an agent answered");
  assert.equal(totals.items > 200, true, "and enough items to group across pages");
});

// ---------------------------------------------------------------------------
// The fixtures are fake in content
// ---------------------------------------------------------------------------
//
// This repository is public. These files came out of a real state directory, so
// the test that matters most here is the one that fails if any of it came with
// them. Two passes: every prose field has to BE a slice of the scrub script's
// lorem corpus, which nothing a person wrote can be, and the raw bytes have to
// carry none of the shapes a secret or an identity takes.

function proseValues(events) {
  const out = [];
  function walk(node, at) {
    if (typeof node === "string") {
      if ((scrub.TABLE[at] || "text") === "text") out.push({ at: at, value: node });
      return;
    }
    if (node === null || typeof node !== "object") return;
    if (Array.isArray(node)) {
      node.forEach((each) => walk(each, at + "[]"));
      return;
    }
    Object.keys(node).forEach((key) => walk(node[key], at ? at + "." + key : key));
  }
  events.forEach((event) => walk(event, ""));
  return out;
}

test("every prose field in the fixtures is a placeholder, not something a person wrote", () => {
  let checked = 0;
  FIXTURES.forEach((fixture) => {
    proseValues(eventsOf(fixture.file)).forEach((found) => {
      checked += 1;
      assert.equal(
        scrub.isPlaceholder(found.value),
        true,
        fixture.file + ": " + found.at + " is not a lorem slice, so it may be real text"
      );
    });
  });
  assert.equal(checked > 10000, true, "and there really were prose fields to check");
});

test("the fixture bytes carry no address, url, secret or name", () => {
  // Every origin the scrub mints, so the one URL shape that is allowed to be in
  // these files is named rather than pattern-matched.
  const allowedOrigins = /^http:\/\/127\.0\.0\.1:4\d{3}$/;

  const banned = [
    { name: "an email address or a handle", pattern: /@/ },
    { name: "a url", pattern: /https?:\/\/(?!127\.0\.0\.1:4\d{3}\b)/ },
    { name: "a secret-length hex string", pattern: /\b[0-9a-f]{32,}\b/ },
    { name: "a home directory path", pattern: /\/(Users|home)\// },
    { name: "Ken's name", pattern: /kenneth|stclair|st\.\s*clair|\bken\b/i },
    { name: "a windows path", pattern: /[A-Za-z]:\\/ }
  ];

  FIXTURES.forEach((fixture) => {
    const text = fs.readFileSync(path.join(FIXTURE_DIR, fixture.file), "utf8");
    banned.forEach((rule) => {
      const hit = text.match(rule.pattern);
      assert.equal(
        hit,
        null,
        fixture.file + " contains " + rule.name + ": " + JSON.stringify(hit ? hit[0] : "")
      );
    });

    // And the origins really are only the minted ones.
    eventsOf(fixture.file).forEach((event) => {
      [event.origin, event.record && event.record.page_origin].forEach((origin) => {
        if (typeof origin !== "string" || origin === "null") return;
        assert.equal(allowedOrigins.test(origin), true, fixture.file + ": unexpected origin " + origin);
      });
    });
  });
});
