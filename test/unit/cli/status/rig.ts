/*
 * read-when: Writing a test of src/cli/status/ or src/cli/session/ that needs a state folder with reviews in it.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { EVENT, newEvent } from "../../../../src/contract/events.ts";
import type { NewEventInput } from "../../../../src/contract/events.ts";
import { newItem } from "../../../../src/domain/item-revisions.ts";
import { isSafeId } from "../../../../src/contract/safe-id.ts";
import { createStore } from "../../../../src/server/sessions/agent-sessions.ts";
import type { SessionStore } from "../../../../src/server/sessions/agent-sessions.ts";
import { createEventLog } from "../../../../src/server/store/event-log.ts";
import { ensureReviewDir, metaPath } from "../../../../src/server/store/state-dir.ts";

export interface World {
  readonly dir: string;
  readonly sessions: SessionStore;
  review(id: string, session: string, meta?: Record<string, unknown>): void;
  item(review: string, id: string, note: string, state?: "ready" | "draft"): void;
  end(review: string): void;
}

let made = 0;

export function world(t: TestContext): World {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-cli-status-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const log = createEventLog({ dir });
  const sessions = createStore({ dir });
  function append(review: string, input: Omit<NewEventInput, "review" | "event_id">, extra: Record<string, unknown> = {}): void {
    assert.ok(isSafeId(review));
    made += 1;
    log.append(review, [{ ...newEvent({ ...input, review, event_id: "ev_" + String(made) }), ...extra }]);
  }
  return {
    dir,
    sessions,
    review(id, session, meta = {}) {
      ensureReviewDir(dir, id);
      if (session !== "legacy") sessions.create({ id: session });
      fs.writeFileSync(metaPath(dir, id), JSON.stringify({ id, token: "t".repeat(16), agent_session_id: session, ...meta }));
      append(id, { event: EVENT.REVIEW_CREATED }, { token: "t".repeat(16), agent_session_id: session });
    },
    item(review, id, note, state = "ready") {
      const record = {
        ...newItem({ kind: "comment", state, note, page_origin: "http://127.0.0.1:8000", page_path: "/report.html", page_seq: 1 }),
        id
      };
      append(review, {
        event: state === "draft" ? EVENT.ITEM_CREATED : EVENT.ITEM_READY,
        item: id,
        rev: record.rev,
        page_path: "/report.html",
        page_seq: 1,
        payload: { draft: state === "draft", record }
      });
    },
    end(review) {
      append(review, { event: EVENT.REVIEW_ARCHIVED });
    }
  };
}
