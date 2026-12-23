/*
 * read-when: Changing src/browser/library-page/answers.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { afterOpen, afterRename, afterRequest, afterStar, beginOpen, beginRename, beginStar, popupBlocked, tabFor } from "../../../../src/browser/library-page/answers.ts";
import type { OpenResult } from "../../../../src/browser/library-page/answers.ts";
import { afterList, beginEdit, targetKey, withDraft, withNote, withPanel, withQuery, withExpanded } from "../../../../src/browser/library-page/state.ts";
import type { PageState, RenameTarget } from "../../../../src/browser/library-page/state.ts";
import { NO_ANSWER, ok, refusal } from "./support/answers.ts";
import { NOW, cardIn, freshList, okState, read, reviewIn, rowOf, sessionIn, view } from "./support/list.ts";
import type { RawList } from "./support/list.ts";

interface Sent {
  readonly tab?: boolean;
  readonly handoff?: boolean;
}

function begun(id: string, sent: Sent = {}, list: RawList = freshList(), state: PageState = okState()): PageState {
  return beginOpen(state, read(list), id, { tab: sent.tab ?? true, handoff: sent.handoff ?? true });
}

function answered(id: string, result: OpenResult, sent: Sent = {}, list: RawList = freshList()): PageState {
  return afterOpen(begun(id, sent, list), read(list), id, result, NOW);
}

const NOTHING_ASKED = { request_id: null, not_asked: null };
const URL = "http://127.0.0.1:5000/f.html";

function banner(state: PageState, list: RawList = freshList()): string | null {
  return view(list, state).banner?.text ?? null;
}

function noteText(state: PageState, id: string, list: RawList = freshList()): string | null {
  return rowOf(list, id, state).note?.text ?? null;
}

test("a tab is sent only to this computer's address or a Lahe site, and closed otherwise", () => {
  const good = ok({ url: URL });
  assert.deepEqual(tabFor(good), { tab: { kind: "go", url: URL }, result: good });
  const site = ok({ url: "http://a.lahe.localhost:1483/x" });
  assert.equal(tabFor(site).tab.kind, "go");
  assert.deepEqual(tabFor(ok({ url: "http://evil.test/" })), { tab: { kind: "close" }, result: { ok: false, reason: "bad-address" } });
  assert.deepEqual(tabFor(ok({ url: 4 })).result, { ok: false, reason: "bad-address" });
  const queued = ok({ url: null, request_id: "q" });
  assert.deepEqual(tabFor(queued), { tab: { kind: "close" }, result: queued });
  assert.deepEqual(tabFor(NO_ANSWER), { tab: { kind: "close" }, result: NO_ANSWER });
});

test("Open, handing over: the banner says so while it is in flight", () => {
  assert.equal(banner(begun("r_mounted")), 'Opening "Figure" in a new tab and handing it to document index.');
});

test("Open to read: the banner says only that it is opening", () => {
  assert.equal(banner(begun("r_mounted", { handoff: false })), 'Opening "Figure" in a new tab.');
  assert.equal(banner(begun("r_dev", { tab: false })), null, "no tab, nothing says one is opening");
});

test("Open clears the row's note, panel and dialog", () => {
  const before = withPanel(withNote(okState(), "r_mounted", { text: "old", tone: "warn" }, NOW), "r_mounted");
  const state = begun("r_mounted", {}, freshList(), before);
  assert.equal(state.notes.has("r_mounted"), false);
  assert.equal(state.panel, null);
});

test("after Open, the banner waits for the agent, and says it is watching only once it answers", () => {
  const list = freshList();
  const state = answered("r_mounted", ok({ url: URL, request_id: "cq_new", not_asked: null }));
  assert.equal(banner(state, list), '"Figure" is open in a new tab. Waiting for document index to start watching it.');
  reviewIn(list, "r_mounted")["request"] = { id: "cq_new", action: "pickup", at: new Date(NOW).toISOString(), state: "done", by_name: "document index", text: "watching", answered_at: new Date(NOW).toISOString() };
  assert.equal(banner(state, list), '"Figure" is open in a new tab, and document index is watching it.');
  Object.assign(reviewIn(list, "r_mounted")["request"] ?? {}, { state: "refused" });
  assert.equal(banner(state, list), null, "a refusal is the row's to say, not a success banner");
  Object.assign(reviewIn(list, "r_mounted")["request"] ?? {}, { state: "expired" });
  assert.equal(banner(state, list), null);
});

test("Open on a session the attached agent already watches is done at once", () => {
  const state = answered("r_old4", ok({ url: URL, ...NOTHING_ASKED }));
  assert.equal(banner(state), '"Page Four" is open in a new tab, and document index is watching it.');
});

test("Open to read ends with a plain opened banner", () => {
  const state = answered("r_mounted", ok({ url: URL, ...NOTHING_ASKED }), { handoff: false });
  assert.equal(banner(state), '"Figure" is open in a new tab.');
});

test("Open with the queue full says no agent was asked", () => {
  const state = answered("r_mounted", ok({ url: URL, request_id: null, not_asked: "queue_full" }));
  assert.equal(banner(state), null);
  assert.equal(noteText(state, "r_mounted"), "Opened. No agent was asked: too many hand-overs are waiting.");
});

test("Open whose request could not be written says it opened and why nobody was asked", () => {
  const state = answered("r_mounted", ok({ url: URL, request_id: null, not_asked: "not_written" }));
  assert.equal(banner(state), null);
  assert.equal(noteText(state, "r_mounted"), "Opened. No agent was asked: Lahe could not write the request down.");
});

test("Open with no agent says nobody is watching it", () => {
  const state = answered("r_mounted", ok({ url: URL, request_id: null, not_asked: "no_agent" }));
  assert.equal(noteText(state, "r_mounted"), "Opened. No agent is attached to watch it.");
});

test("Open through an agent says it is waiting on the row", () => {
  const state = answered("r_dev", ok({ url: null, request_id: "cq_dev", not_asked: null }), { tab: false });
  assert.equal(banner(state), null);
  const note = rowOf(freshList(), "r_dev", state).note;
  assert.deepEqual([note?.text, note?.busy], ["Waiting for document index.", true]);
});

test("Open with a request already waiting opens, and says the agent is already asked", () => {
  const state = answered("r_stale", ok({ url: URL, request_id: null, not_asked: "request_pending" }));
  assert.equal(banner(state), '"Stale Projection" is open in a new tab.');
  assert.equal(noteText(state, "r_stale"), "Already waiting for document index.");
});

test("Open on a servable row that no server could restart waits for the agent instead", () => {
  const state = answered("r_stale", ok({ url: null, request_id: "cq_s", not_asked: null }));
  assert.equal(banner(state), null, "no tab opened, so no banner says one did");
  assert.equal(noteText(state, "r_stale"), "Waiting for document index.");
  assert.equal(rowOf(freshList(), "r_stale", state).note?.busy, true);
});

test("an Open refused for confirmation raises the dialog; for no agent, the hand-off panel", () => {
  const confirm = answered("r_mounted", refusal(409, "PROTO_CONFIRM_NEEDED"));
  assert.deepEqual(confirm.dialog, { review: "r_mounted", action: "open" });
  assert.equal(banner(confirm), null);
  assert.deepEqual(answered("r_dev", refusal(409, "PROTO_NO_AGENT")).panel, { review: "r_dev", reason: "no_agent", copied: null });
});

test("an Open refused for another reason shows the helper's message and remedy on the row", () => {
  const state = answered("r_mounted", refusal(409, "PROTO_NOT_OPENABLE", "This document cannot be opened.", "Ask an agent."));
  assert.equal(noteText(state, "r_mounted"), "This document cannot be opened. Ask an agent.");
});

test("an Open whose token is refused turns into the restarted banner", () => {
  assert.equal(banner(answered("r_mounted", refusal(401, "PROTO_UNAUTHORIZED"))), "Lahe restarted, reload this page.");
});

test("an Open that returns a URL the check refuses says so and opens nothing", () => {
  const state = answered("r_mounted", { ok: false, reason: "bad-address" });
  assert.equal(banner(state), null);
  assert.equal(noteText(state, "r_mounted"), "Lahe answered with an address that is not on this computer, so the Library did not open it.");
});

test("no answer to an Open says Lahe is not running", () => {
  assert.equal(banner(answered("r_mounted", NO_ANSWER)), "Lahe is not running. Ask an agent to open the lahe library.");
});

test("an Open for a review the library no longer has settles, naming it by id", () => {
  const list = freshList();
  const empty = read({ sessions: [] });
  const state = beginOpen(okState(), empty, "r_gone", { tab: true, handoff: true });
  assert.equal(state.opening.has("r_gone"), true);
  const after = afterOpen(state, empty, "r_gone", ok({ url: URL, ...NOTHING_ASKED }), NOW);
  assert.equal(after.opening.size, 0);
  assert.equal(view(list, after).banner?.text, '"r_gone" is open in a new tab.');
});

test("Open shows busy while its request is in flight, with or without a tab", () => {
  assert.equal(rowOf(freshList(), "r_mounted", begun("r_mounted")).buttons.open.busy, true);
  assert.equal(rowOf(freshList(), "r_dev", begun("r_dev", { tab: false })).buttons.open.busy, true);
});

test("Open is clickable again once its answer arrives, success or failure", () => {
  const list = freshList();
  const state = answered("r_mounted", ok({ url: URL, ...NOTHING_ASKED }));
  assert.equal(rowOf(list, "r_mounted", state).buttons.open.busy, false);
  const failed = afterOpen(begun("r_mounted", {}, list, state), read(list), "r_mounted", NO_ANSWER, NOW);
  assert.equal(rowOf(list, "r_mounted", failed).buttons.open.busy, false);
});

test("Open that left a newer review's rail alone says which review holds it", () => {
  const state = answered("r_mounted", ok({ url: URL, ...NOTHING_ASKED, held_by: { review: "r_newer", name: "Figure v2" } }), { handoff: false });
  const note = rowOf(freshList(), "r_mounted", state).note;
  assert.equal(note?.text, 'Opened. This file\'s review is "Figure v2", so the page shows its comments. Open did not move the chat bar.');
  assert.equal(note.tone, "info");
  assert.equal(banner(state), '"Figure" is open in a new tab.');
});

test("Open with no one holding the rail says nothing extra", () => {
  const state = answered("r_mounted", ok({ url: URL, ...NOTHING_ASKED, held_by: null }), { handoff: false });
  assert.equal(noteText(state, "r_mounted"), null);
});

test("a retired review's row says so, and Open says it answers on no page", () => {
  const list = freshList();
  reviewIn(list, "r_mounted")["retired"] = true;
  assert.ok(rowOf(list, "r_mounted").badges.some((b) => b.text === "review retired"));
  const state = answered("r_mounted", ok({ url: URL, ...NOTHING_ASKED, held_by: null, retired: true }), { handoff: false }, list);
  assert.match(noteText(state, "r_mounted", list) ?? "", /This review was retired, so it answers on no page/);
});

test("a blocked pop-up sends nothing and says how to fix it", () => {
  assert.equal(noteText(popupBlocked(okState(), "r_stale", NOW), "r_stale"), "The browser blocked the new tab. Allow pop-ups for this page, then press Open again.");
});

function requested(id: string, answer: ReturnType<typeof ok>, list: RawList = freshList(), action: "pickup" | "launch" = "pickup"): PageState {
  return afterRequest(okState(), read(list), id, action, answer, NOW);
}

test("a queued request shows waiting at once, before the next poll", () => {
  const row = rowOf(freshList(), "r_old4", requested("r_old4", ok({ request_id: "cq_x" })));
  assert.equal(row.note?.text, "Waiting for document index.");
  assert.equal(row.buttons.pickup.busy, true);
});

test("a request refused as already pending says so; one refused as queue full says no agent was asked", () => {
  assert.equal(noteText(requested("r_old4", refusal(409, "PROTO_REQUEST_PENDING")), "r_old4"), "Already waiting for document index.");
  assert.equal(noteText(requested("r_old4", refusal(409, "PROTO_QUEUE_FULL")), "r_old4"), "No agent was asked: too many hand-overs are waiting.");
  assert.deepEqual(requested("r_old4", refusal(409, "PROTO_NO_AGENT"), freshList(), "launch").panel, { review: "r_old4", reason: "no_agent", copied: null });
});

test("a launch the helper did itself shows its words", () => {
  const launched = rowOf(freshList(), "r_old4", requested("r_old4", ok({ launched: true, text: "Launched.", request_id: "cq" }), freshList(), "launch")).note;
  assert.deepEqual([launched?.text, launched?.tone, launched?.busy], ["Launched.", "ok", false]);
  const failed = rowOf(freshList(), "r_old4", requested("r_old4", ok({ launched: false }), freshList(), "launch")).note;
  assert.deepEqual([failed?.text, failed?.tone], ["Opening a new Terminal window.", "warn"]);
});

test("a pick-up answered with no request id says the agent already has it, not waiting", () => {
  const row = rowOf(freshList(), "r_mounted", requested("r_mounted", ok({ request_id: null })));
  assert.equal(row.note?.text, "document index already has it. Nothing was sent.");
  assert.equal(row.note.busy, false);
  assert.equal(row.buttons.handTo?.busy, false);
});

function starred(id: string, want: boolean, answer: ReturnType<typeof ok>, state: PageState = okState(), next = 2): PageState {
  return afterStar(beginStar(state, id), id, want, answer, NOW, next);
}

test("a star changes only when the helper answers", () => {
  const list = freshList();
  const pending = rowOf(list, "r_mounted", beginStar(okState(), "r_mounted")).star;
  assert.deepEqual(pending, { on: false, pending: true });
  const state = starred("r_mounted", true, ok({ review: "r_mounted", starred: true }));
  assert.deepEqual(rowOf(list, "r_mounted", state).star, { on: true, pending: false });
  assert.deepEqual(rowOf(list, "r_mounted", afterList(state, 1)).star, { on: true, pending: false }, "a list asked for before the answer");
  assert.equal(rowOf(list, "r_mounted", afterList(state, 2)).star.on, false, "the next list disagrees, and it counts");
});

test("a failed star puts the row back and says why", () => {
  const state = starred("r_brief", false, refusal(500, "PROTO_CATALOG_UNREADABLE", "The stars file cannot be read.", "Move catalog.json aside and try again."));
  const row = rowOf(freshList(), "r_brief", state);
  assert.deepEqual(row.star, { on: true, pending: false });
  assert.equal(row.note?.text, "Couldn't save the star: Move catalog.json aside and try again. The star goes back.");
});

test("a failed star with no remedy uses the helper's message", () => {
  assert.equal(noteText(starred("r_mounted", true, refusal(500, "X", "Something broke.", null)), "r_mounted"), "Couldn't save the star: Something broke. The star goes back.");
});

test("a star with no answer at all says Lahe is not running, and a 401 says it restarted", () => {
  assert.equal(noteText(starred("r_mounted", true, NO_ANSWER), "r_mounted"), "Couldn't save the star: Lahe is not running. The star goes back.");
  assert.equal(starred("r_mounted", true, refusal(401, null)).list.kind, "restarted");
});

const BRIEF: RenameTarget = { kind: "review", review: "r_brief" };
const OLD3: RenameTarget = { kind: "session", session: "s_old3", card: "s_old3:earlier" };

function nameOf(state: PageState, list: RawList = freshList()): string {
  return rowOf(list, "r_brief", state).name.text;
}

test("editing opens a field with the current name, and saving shows the new name at once", () => {
  const list = freshList();
  assert.deepEqual(rowOf(list, "r_brief", beginEdit(okState(), BRIEF)).name.editing, { typed: "Feature Brief: Coach Activity" });
  assert.equal(rowOf(list, "r_brief").name.editing, null);
  const sent = beginRename(withDraft(beginEdit(okState(), BRIEF), BRIEF, "  New name "), BRIEF, "  New name ");
  assert.equal(rowOf(list, "r_brief", sent).name.editing, null);
  assert.equal(nameOf(sent), "New name");
  const kept = afterRename(sent, BRIEF, "  New name ", ok({ review: "r_brief", name: "New name" }), NOW, 2);
  assert.equal(nameOf(kept), "New name");
  assert.equal(kept.drafts.size, 0, "the typing is forgotten");
  assert.equal(nameOf(afterList(kept, 2)), "Feature Brief: Coach Activity", "the next list counts, agreeing or not");
});

test("a failed rename goes back, says why, and keeps the typing for the next try", () => {
  const list = freshList();
  const sent = beginRename(withDraft(beginEdit(okState(), BRIEF), BRIEF, "Other"), BRIEF, "Other");
  const failed = afterRename(sent, BRIEF, "Other", NO_ANSWER, NOW, 2);
  assert.equal(nameOf(failed), "Feature Brief: Coach Activity");
  assert.equal(noteText(failed, "r_brief"), "Couldn't save the rename: Lahe is not running. The old name goes back.");
  assert.deepEqual(rowOf(list, "r_brief", beginEdit(failed, BRIEF)).name.editing, { typed: "Other" });
  const again = beginRename(failed, BRIEF, "Other");
  assert.equal(again.notes.has("r_brief"), false, "the last rename's note goes");
  assert.equal(afterRename(sent, BRIEF, "Other", refusal(401, null), NOW, 2).list.kind, "restarted");
});

test("a rename that succeeds while the same name is being edited again keeps the typing", () => {
  const sent = beginRename(withDraft(beginEdit(okState(), BRIEF), BRIEF, "One"), BRIEF, "One");
  const again = withDraft(beginEdit(sent, BRIEF), BRIEF, "Two");
  const done = afterRename(again, BRIEF, "One", ok({ name: "One" }), NOW, 2);
  assert.equal(done.drafts.get(targetKey(BRIEF)), "Two");
});

test("an answer to a name that has since been typed over changes nothing", () => {
  const first = beginRename(okState(), BRIEF, "One");
  const second = beginRename(first, BRIEF, "Two");
  assert.equal(afterRename(second, BRIEF, "One", ok({ name: "One" }), NOW, 2), second);
  assert.equal(afterRename(second, BRIEF, "One", NO_ANSWER, NOW, 2), second);
});

test("a rename saved for one name leaves a field opened on another alone", () => {
  const other: RenameTarget = { kind: "review", review: "r_spec" };
  assert.deepEqual(beginRename(beginEdit(okState(), other), BRIEF, "x").renaming, other);
});

test("a failed session rename says why in the card it was typed on, and opens it", () => {
  const list = freshList();
  Object.assign(sessionIn(list, "s_old3"), { custom_name: null });
  const closed = withExpanded(okState(), "s_old3:earlier", false);
  const sent = beginRename(withDraft(beginEdit(closed, OLD3), OLD3, "Loose"), OLD3, "Loose");
  assert.equal(cardIn(view(list, sent), "s_old3:earlier").name.text, "Loose");
  const failed = afterRename(sent, OLD3, "Loose", refusal(500, "X", "Disk full.", null), NOW, 2);
  const card = cardIn(view(list, failed), "s_old3:earlier");
  assert.equal(card.open, true);
  assert.deepEqual(card.notes[0], { text: "Couldn't save the rename: Disk full. The old name goes back.", tone: "warn" });
  assert.deepEqual(cardIn(view(list, beginEdit(failed, OLD3)), "s_old3:earlier").name.editing, { typed: "Loose" });
  assert.equal(beginRename(failed, OLD3, "Loose").renameNotes.size, 0);
  const searching = withExpanded(withQuery(failed, "unnamed"), "s_old3:earlier", false);
  const again = afterRename(beginRename(searching, OLD3, "Loose"), OLD3, "Loose", NO_ANSWER, NOW, 2);
  assert.equal(cardIn(view(list, again), "s_old3:earlier").open, true);
});
