// read-when: Changing what the helper says when it drops a malformed item event, or when this test fails.

// The one projection case that drives the old path: the drop is reported in the
// helper log. The rest are in test/unit/server/store/review-projection.test.ts.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const logModule = require("../../src/server/store/event-log.ts");
const stateDir = require("../../src/server/store/state-dir.ts");
const projection = require("../../src/server/store/projector.ts");
const protocol = require("../../src/contract/events.ts");
const record = Object.assign({}, require("../../src/contract/record.ts"), require("../../src/domain/item-revisions.ts"), require("../../src/domain/item-status.ts"));

const REVIEW = "projection-review";

let counter = 0;
function eventId() {
  counter += 1;
  return "evt_proj_" + counter;
}

function post(log, item, type) {
  log.append(REVIEW, [
    protocol.newEvent({
      event: type || (record.isDraft(item) ? protocol.EVENT.ITEM_CREATED : protocol.EVENT.ITEM_READY),
      event_id: eventId(),
      review: REVIEW,
      item: item[record.FIELD.ID],
      rev: item[record.FIELD.REV],
      page_path: item[record.FIELD.PAGE_PATH],
      page_title: item[record.FIELD.PAGE_TITLE],
      page_seq: item[record.FIELD.PAGE_SEQ],
      payload: { draft: record.isDraft(item), record: item }
    })
  ]);
  return item;
}

function itemOf(overrides) {
  return record.newItem(
    Object.assign(
      {
        kind: record.KIND.COMMENT,
        state: record.STATE.READY,
        note: "the reviewer's own words",
        page_origin: "http://127.0.0.1:4321",
        page_path: "/",
        page_title: "Coach",
        page_seq: 1
      },
      overrides || {}
    )
  );
}

function allItems(projected) {
  return projected.pages.reduce((out, page) => out.concat(page.items), []);
}

test("a malformed item event is reported, not silently dropped (NEW-5)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-proj-bad-"));
  const lines = [];
  const log = logModule.createEventLog({ dir: dir, onHelperLog: (l) => lines.push(l) });
  stateDir.ensureReviewDir(dir, REVIEW);

  // A well-formed ready item, so the projection has real work to do.
  post(log, itemOf({ id: "itm_ok", note: "this one is fine" }));

  // An item event carrying NO record. The log accepts it (the event type is
  // known); the projection cannot build an item from it. Before NEW-5 this was
  // dropped with no log, no reject and no chip, asymmetric with the reply path.
  log.append(REVIEW, [
    protocol.newEvent({
      event: protocol.EVENT.ITEM_READY,
      event_id: "evt_bad",
      review: REVIEW,
      item: "itm_bad",
      rev: 1,
      payload: { draft: false }
    })
  ]);

  const projector = projection.createProjector({ dir: dir, log: log });
  projector.watch(REVIEW);
  projector.tick();

  // The good item still reaches the file.
  const parsed = JSON.parse(fs.readFileSync(stateDir.reviewJsonPath(dir, REVIEW), "utf8"));
  assert.equal(allItems(parsed).length, 1);
  assert.equal(allItems(parsed)[0].id, "itm_ok");

  // And the drop is reported, naming the dropped event.
  const diagnostic = lines.filter((l) => /malformed item event/i.test(l) && l.includes("evt_bad"));
  assert.equal(diagnostic.length >= 1, true, "the dropped item event is reported, not silently discarded");
});

// A `page.visited` event carries the source hint `add --source` (or `review`'s
// own Markdown --source) recorded. Nothing folded it into review.json before:
// every item read `source_hint: {known: false, ...}` even on a review where
// `--source` had been recorded on disk, and the instruction told the agent not
// to trust the file it was reading about (Ken, 2026-08-18).

// Free writing (docs/features/20260928.01_free_writing, plan Task 1.6)

