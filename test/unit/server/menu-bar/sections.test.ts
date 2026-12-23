/*
 * read-when: Changing src/server/menu-bar/sections.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { factsOf, LIST_MAX, sectionsOf } from "../../../../src/server/menu-bar/sections.ts";
import type { MenuRowFacts, Windows } from "../../../../src/server/menu-bar/sections.ts";
import type { SessionNow } from "../../../../src/server/library/listed-parts.ts";
import { partOf, rowOf, sessionOf } from "./menu-rows.ts";

const AT = Date.parse("2026-12-01T10:00:00.000Z");
const iso = (ms: number): string => new Date(ms).toISOString();
const unread = (count: number, atMs: number, questions = 0): { count: number; questions: number; newest_at: string } => ({
  count,
  questions,
  newest_at: iso(atMs)
});

function sections(
  rows: readonly MenuRowFacts[],
  given: { windows?: Windows; sessions?: readonly SessionNow[]; names?: Record<string, string> } = {}
): ReturnType<typeof sectionsOf> {
  return sectionsOf(rows, given.windows ?? new Map(), given.sessions ?? [], given.names ?? {}, AT);
}

test("a row adds up what its parts wait for, and counts no unread reply a page could not take away", () => {
  const facts = factsOf(
    rowOf([
      partOf({ id: "r_live", lastMs: 9, waiting: 1, unread: unread(2, AT - 5, 1) }),
      partOf({ id: "r_ended", waiting: 2, ended: true, unread: unread(1, AT) }),
      partOf({ id: "r_gone", openable: "missing", unread: unread(1, AT) }),
      partOf({ id: "r_copy", kind: "worktree", unread: unread(1, AT) })
    ])
  );
  assert.deepEqual(
    [facts.review, facts.ids, facts.lastMs, facts.waiting, facts.unread, facts.questions, facts.newestMs],
    ["r_live", ["r_live", "r_ended", "r_gone", "r_copy"], 9, 3, 2, 1, AT - 5]
  );
});

test("waiting on you is never cut: open documents first, then the newest reply", () => {
  const rows = [...Array(LIST_MAX + 3).keys()].map((n) =>
    factsOf(rowOf([partOf({ id: "r_" + String(n).padStart(2, "0"), unread: unread(1, AT + n) })]))
  );
  const answer = sections(rows, { windows: new Map([["r_01", { focused: false }]]) });
  assert.equal(answer.waiting_on_you.count, LIST_MAX + 3);
  assert.equal(answer.waiting_on_you.documents.length, LIST_MAX + 3);
  assert.deepEqual(
    answer.waiting_on_you.documents.slice(0, 3).map((d) => [d.review, d.open, d.newest_at]),
    [
      ["r_01", true, iso(AT + 1)],
      ["r_10", false, iso(AT + 10)],
      ["r_09", false, iso(AT + 9)]
    ]
  );
});

test("waiting on agents totals every row and lists the newest; the other lists show the first and count the rest", () => {
  const rows = [...Array(LIST_MAX + 2).keys()].map((n) => factsOf(rowOf([partOf({ id: "r_" + String(n), lastMs: AT + n, waiting: 2 })])));
  const answer = sections(rows, { windows: new Map(rows.map((r) => [r.review, { focused: r.review === "r_3" }])) });
  assert.deepEqual([answer.waiting_on_agents.count, answer.waiting_on_agents.more, answer.waiting_on_agents.documents.length], [20, 2, 8]);
  assert.equal(answer.waiting_on_agents.documents[0]?.review, "r_9");
  assert.deepEqual([answer.open_documents.count, answer.open_documents.more, answer.open_documents.items.length], [10, 2, 8]);
  assert.deepEqual(
    answer.open_documents.items.filter((d) => d.focused).map((d) => d.review),
    ["r_3"]
  );
  assert.deepEqual([answer.recent.more, answer.recent.items[0]?.last], [2, iso(AT + 9)]);
});

test("rows with the same time are ordered by the review's id, higher first", () => {
  const rows = ["r_a", "r_c", "r_b"].map((id) => factsOf(rowOf([partOf({ id, lastMs: AT })])));
  assert.deepEqual(
    sections(rows).recent.items.map((d) => d.review),
    ["r_c", "r_b", "r_a"]
  );
});

test("a title and a path are cleaned, a path outside home shows the file's name alone", () => {
  const rows = [
    factsOf(rowOf([partOf({ id: "r_a", lastMs: 2, docPath: "/opt/secret/plan.md" })], { displayName: "Plan\u202E\u0007", docHint: "/opt/secret/plan.md" })),
    factsOf(rowOf([partOf({ id: "r_b", lastMs: 1 })], { displayName: "\u0000", docHint: null }))
  ];
  assert.deepEqual(
    sections(rows).recent.items.map((d) => [d.title, d.path_hint]),
    [
      ["Plan", "plan.md"],
      ["r_b.md", "r_b.md"]
    ]
  );
});

test("the reviewer's own name for a row is its title, cleaned", () => {
  const rows = [factsOf(rowOf([partOf({ id: "r_a" })], { customName: "Mine\u2028now" }))];
  assert.equal(sections(rows).recent.items[0]?.title, "Minenow");
});

test("sessions: open counts those not closed, connected those with an agent, named and ordered", () => {
  const rows = [
    factsOf(rowOf([partOf({ id: "r_new", sessionId: "s_row", lastMs: 9 })])),
    factsOf(rowOf([partOf({ id: "r_old", sessionId: "s_row", lastMs: 1 })]))
  ];
  const watching = (id: string, state: "listening" | "working", at: string | null): SessionNow["watching"] => ({
    session: id,
    name: null,
    state,
    last_active: at
  });
  const answer = sections(rows, {
    sessions: [
      sessionOf("s_row", { watching: watching("s_row", "listening", iso(AT - 10)) }),
      sessionOf("s_renamed", { watching: watching("s_renamed", "working", iso(AT)) }),
      sessionOf("s_named", { name: "Own\u0007 name", started_at: iso(AT - 20), watching: watching("s_named", "working", null) }),
      sessionOf("s_quiet"),
      sessionOf("s_closed", { closed: true, watching: watching("s_closed", "working", iso(AT)) })
    ],
    names: { s_renamed: "In my\u202E words" }
  });
  assert.equal(answer.sessions.open, 4);
  assert.deepEqual(answer.sessions.connected.items, [
    { session: "s_renamed", name: "In my words", presence: "working", last_heard_at: iso(AT), review: null },
    { session: "s_row", name: "Title of r_new", presence: "listening", last_heard_at: iso(AT - 10), review: "r_new" },
    { session: "s_named", name: "Own name", presence: "working", last_heard_at: iso(AT - 20), review: null }
  ]);
});

test("a session with no name anywhere and nothing heard is its id, at the time of the answer", () => {
  const answer = sections([], {
    sessions: [sessionOf("s_bare", { watching: { session: "s_bare", name: null, state: "working", last_active: null } })]
  });
  assert.deepEqual(answer.sessions.connected.items[0], {
    session: "s_bare",
    name: "s_bare",
    presence: "working",
    last_heard_at: iso(AT),
    review: null
  });
});
