/*
 * read-when: Changing src/browser/library-page/row-view.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { noticeTexts } from "../../../../src/browser/library-page/row-view.ts";
import { decide } from "../../../../src/browser/library-page/clicks.ts";
import { afterRequest, beginRename } from "../../../../src/browser/library-page/answers.ts";
import { withCopied, withMenu, withNote, withPagesOpen, withPanel, withShowMissing } from "../../../../src/browser/library-page/state.ts";
import type { PageState } from "../../../../src/browser/library-page/state.ts";
import { handoffMessage } from "../../../../src/contract/agent-liveness.ts";
import { TEXT } from "../../../../src/browser/library-page/wording.ts";
import { ok } from "./support/answers.ts";
import { NOW, freshList, noticesOf, okState, read, reviewIn, rowOf, sessionIn } from "./support/list.ts";
import type { RawList } from "./support/list.ts";

function row(id: string, list: RawList = freshList(), state: PageState = okState()): ReturnType<typeof rowOf> {
  return rowOf(list, id, state);
}

const shownMissing = (): PageState => withShowMissing(okState(), true);
const texts = (list: RawList, id: string, state: PageState = okState()): readonly string[] => noticesOf(row(id, list, state));
const badges = (id: string, list: RawList = freshList(), state: PageState = okState()): readonly string[] => row(id, list, state).badges.map((b) => b.text);

test("a waiting request says who it waits for, and marks the asked button busy", () => {
  const r = row("r_brief");
  assert.equal(r.note?.text, "Waiting for document index.");
  assert.equal(r.note.busy, true);
  assert.equal(r.buttons.pickup.busy, true);
  assert.equal(r.buttons.launch.busy, false);
  assert.equal(r.buttons.pickup.enabled, true, "a second click is allowed so it can say it is already waiting");
});

test("a done request shows the agent's answer", () => {
  const r = row("r_spec");
  assert.equal(r.note?.text, "document index: watching Shared Title");
  assert.equal(r.note.busy, false);
  assert.equal(r.buttons.pickup.busy, false);
  assert.equal(r.buttons.pickup.enabled, true);
});

test("a refused launch says why, once, and offers the hand-off message", () => {
  const r = row("r_notes");
  assert.equal(r.note?.text, "document index couldn't take it: I can't open a terminal here.");
  assert.equal(r.note.copyHandoff, true);
  assert.equal(r.buttons.launch.enabled, true);
});

test("a refused pick-up does not offer the hand-off message", () => {
  const list = freshList();
  Object.assign(reviewIn(list, "r_notes")["request"] ?? {}, { action: "pickup" });
  assert.equal(row("r_notes", list).note?.copyHandoff, false);
});

test("an expired request from the list words its reason", () => {
  const r = row("r_wt_gone");
  assert.equal(r.note?.text, "Not picked up. document index stopped watching before it answered.");
  assert.equal(r.buttons.pickup.busy, false);
});

test("a row with no request has no note", () => {
  assert.equal(row("r_mounted").note, null);
});

function expired(action: string, reason: string | undefined, id = "r_wt_gone"): ReturnType<typeof rowOf> {
  const list = freshList();
  const from = reviewIn(list, "r_wt_gone");
  const request: unknown = from["request"];
  assert.ok(typeof request === "object" && request !== null);
  const changed = { ...request, action, reason };
  from["request"] = id === "r_wt_gone" ? changed : null;
  reviewIn(list, id)["request"] = changed;
  return row(id, list);
}

test("a pick-up that expired on a timeout says the agent did not answer", () => {
  const r = expired("pickup", "timeout");
  assert.equal(r.note?.text, "Not picked up. document index didn't answer.");
  assert.equal(r.note.copyHandoff, false);
});

test("a pick-up that expired because the agent stopped watching says so", () => {
  assert.equal(expired("pickup", "monitor_dead").note?.text, "Not picked up. document index stopped watching before it answered.");
});

test("a pick-up that expired because another agent was attached says so", () => {
  const r = expired("pickup", "attach_changed");
  assert.equal(r.note?.text, "Not picked up. A different agent was attached before document index answered.");
  assert.equal(r.note.copyHandoff, false);
});

test("an expired request with no reason keeps the did-not-answer wording", () => {
  assert.equal(expired("pickup", undefined).note?.text, "Not picked up. document index didn't answer.");
});

test("an expired launch says no agent was launched and offers the hand-off message", () => {
  const r = expired("launch", "timeout", "r_brief");
  assert.equal(r.note?.text, "No new agent was launched. document index didn't answer.");
  assert.equal(r.note.copyHandoff, true);
});

test("an expired launch after an attach change names both facts", () => {
  const r = expired("launch", "attach_changed", "r_brief");
  assert.equal(r.note?.text, "No new agent was launched. A different agent was attached before document index answered.");
  assert.equal(r.note.copyHandoff, true);
});

test("an expired launch on a worktree row offers the hand-off message", () => {
  const r = expired("launch", "timeout");
  assert.equal(r.note?.text, "No new agent was launched. document index didn't answer.");
  assert.equal(r.note.copyHandoff, true);
});

test("a refusal clears once the agent that refused is no longer the attached, live agent", () => {
  const list = freshList();
  assert.match(row("r_notes", list).note?.text ?? "", /couldn't take it/);
  list.attached = { session: "s_new", name: "fresh agent", watching: true };
  assert.equal(row("r_notes", list).note, null);
  list.attached = null;
  assert.equal(row("r_notes", list).note, null);
});

test("the list's newer answer replaces the page's own waiting note", () => {
  const list = freshList();
  const state = afterRequest(okState(), read(list), "r_old4", "pickup", ok({ request_id: "cq_x" }), NOW);
  reviewIn(list, "r_old4")["request"] = { id: "cq_x", action: "pickup", at: new Date(NOW).toISOString(), state: "expired", by_name: "document index", text: null, answered_at: null };
  assert.equal(row("r_old4", list, state).note?.text, "Not picked up. document index didn't answer.");
});

test("an already-waiting note gives way once the request is answered", () => {
  const list = freshList();
  const decision = decide(read(list), okState(), "r_brief", "pickup");
  assert.ok(decision.kind === "already");
  const state = withNote(okState(), "r_brief", { text: decision.text, tone: "info", untilAnswered: true }, NOW);
  assert.equal(row("r_brief", list, state).note?.text, "Already waiting for document index.");
  Object.assign(reviewIn(list, "r_brief")["request"] ?? {}, { state: "done", text: "watching it" });
  assert.equal(row("r_brief", list, state).note?.text, "document index: watching it");
});

test("a request that changed after the note was written replaces it, and an older one does not", () => {
  const state = withNote(okState(), "r_spec", { text: "mine", tone: "warn" }, Date.parse("2030-01-01T00:00:00Z"));
  assert.equal(row("r_spec", freshList(), state).note?.text, "mine");
  const old = withNote(okState(), "r_spec", { text: "mine", tone: "warn" }, 0);
  assert.equal(row("r_spec", freshList(), old).note?.text, "document index: watching Shared Title");
});

test("the hand-off panel carries the message for the session", () => {
  const list = freshList();
  list.attached = null;
  const panel = row("r_mounted", list, withPanel(okState(), "r_mounted", "no_agent")).panel;
  assert.equal(panel?.intro, "No agent is attached. This is the same hand-off message the chat bar already copies. Paste it into any agent:");
  assert.equal(panel.message, handoffMessage({ from: "library", sessionId: "s_coach", name: "coach activity", stateDir: null, request: null }));
  assert.equal(row("r_mounted", list, withPanel(okState(), "r_mounted", "refused")).panel?.intro, TEXT.PANEL_REFUSED);
  assert.equal(row("r_stale", list, withPanel(okState(), "r_mounted")).panel, null);
});

test("the hand-off panel for a legacy review has no message: there is no session to take over", () => {
  const list = freshList();
  list.attached = null;
  const panel = row("r_legacy", list, withPanel(okState(), "r_legacy")).panel;
  assert.equal(panel?.message, null);
  assert.equal(panel.intro, TEXT.PANEL_NO_SESSION);
});

test("the hand-off panel says whether the copy worked", () => {
  const list = freshList();
  list.attached = null;
  let state = withPanel(okState(), "r_mounted", "no_agent");
  assert.equal(row("r_mounted", list, state).panel?.copyStatus, null);
  state = withCopied(state, "r_mounted", true);
  assert.equal(row("r_mounted", list, state).panel?.copyStatus, "Copied.");
  state = withCopied(state, "r_mounted", false);
  assert.equal(row("r_mounted", list, state).panel?.copyStatus, "Couldn't copy. Select the message and copy it yourself.");
});

test("a row shows its name, where it lives, when, and its counts", () => {
  const r = row("r_brief");
  assert.equal(r.name.text, "Feature Brief: Coach Activity");
  assert.equal(r.path, "docs/brief.html");
  assert.equal(r.lastText, "last 3:40 PM");
  assert.equal(r.waitingText, "3 waiting");
  assert.equal(r.commentsText, "5 comments");
  assert.equal(r.asOfText, null);
  assert.equal(r.star.on, true);
  assert.equal(r.sessionText, null);
});

test("counts that are stale say when they are from", () => {
  assert.equal(row("r_big").asOfText, "counts as of Sat Sep 19, 4:00 PM");
});

test("one comment is singular, and nothing waiting shows no count", () => {
  const r = row("r_shared");
  assert.equal(r.commentsText, "1 comment");
  assert.equal(r.waitingText, null);
});

test("a folded row names its folder and says how many reviews it holds", () => {
  assert.equal(row("r_old2").foldedText, "3 reviews of this folder, shown as one");
});

test("several reviews of one document say so, not 'of this folder'", () => {
  const list = freshList();
  Object.assign(reviewIn(list, "r_brief"), { folded_from: ["r_brief_old"], fold_kind: "document" });
  assert.equal(row("r_brief", list).foldedText, "2 reviews of this document, shown as one");
});

test("badges: review ended and being served now; a row in its own card does not repeat the card's watcher", () => {
  assert.deepEqual(row("r_notes").badges, [{ kind: "ended", text: "review ended" }]);
  assert.deepEqual(row("r_spec").badges, [{ kind: "served", text: "being served now" }]);
  assert.deepEqual(badges("r_badsession"), []);
});

test("a row shown outside its card keeps the watching badge, and says its session", () => {
  const r = row("r_deleted", freshList(), shownMissing());
  assert.deepEqual(r.badges, [{ kind: "watching", text: "agent listening: coach activity" }]);
  assert.equal(r.sessionText, 'session "coach activity"');
});

test("a row outside its card names the watcher's state in its badge", () => {
  const list = freshList();
  Object.assign(sessionIn(list, "s_coach"), { watching: { session: "s_coach", name: "coach activity", state: "working", last_active: null } });
  assert.deepEqual(badges("r_deleted", list, shownMissing()), ["agent working: coach activity"]);
  Object.assign(sessionIn(list, "s_coach"), { watching: null, away: { session: "s_coach", name: "coach activity", last_active: null } });
  assert.deepEqual(badges("r_deleted", list, shownMissing()), []);
});

test("a review with several pages lists them once opened; one page lists nothing", () => {
  const list = freshList();
  reviewIn(list, "r_brief")["pages"] = [
    { title: "Brief", path: "/brief.html" },
    { title: "", path: "/appendix.html" }
  ];
  const open = withPagesOpen(okState(), "r_brief", true);
  assert.deepEqual(row("r_brief", list, open).pages, [
    { title: "Brief", path: "/brief.html" },
    { title: "/appendix.html", path: "/appendix.html" }
  ]);
  assert.deepEqual(row("r_spec", list, open).pages, []);
});

test("a review's page list is collapsed to a count, and opens on request", () => {
  const list = freshList();
  reviewIn(list, "r_brief")["pages"] = [{ title: "One", path: "/1" }, { title: "Two", path: "/2" }, { title: "Three", path: "/3" }];
  const closed = row("r_brief", list);
  assert.deepEqual(closed.pages, []);
  assert.deepEqual(closed.pagesToggle, { text: "3 pages", expanded: false });
  const open = row("r_brief", list, withPagesOpen(okState(), "r_brief", true));
  assert.equal(open.pages.length, 3);
  assert.deepEqual(open.pagesToggle, { text: "3 pages", expanded: true });
  assert.equal(row("r_spec", list).pagesToggle, null);
});

test("the page list names each page's real path, never an internal one", () => {
  const list = freshList();
  reviewIn(list, "r_brief")["pages"] = [
    { title: "Progress", path: "/04_progress-abc.html", source: "docs/04_progress.md" },
    { title: "Herald", path: "/.lahe-source/615d/wireframes/index.html", source: "docs/wireframes/index.html" },
    { title: "Unmapped", path: "/.lahe-source/615d/x.html", source: null }
  ];
  assert.deepEqual(row("r_brief", list, withPagesOpen(okState(), "r_brief", true)).pages.map((p) => p.path), ["docs/04_progress.md", "docs/wireframes/index.html", "x.html"]);
});

test("an unreadable row says so and still lists", () => {
  assert.deepEqual(noticesOf(row("r_badsession")), ["Some of this review's records can't be read."]);
});

test("the notices are worded from their bits in one order", () => {
  assert.deepEqual(noticeTexts(0), []);
  assert.equal(noticeTexts(255).length, 8);
  assert.deepEqual(noticeTexts(255).map((n) => n.tone), ["warn", "quiet", "info", "info", "info", "info", "warn", "quiet"]);
});

test("a missing row has Open disabled with its reason, and Star still works", () => {
  const r = row("r_deleted", freshList(), shownMissing());
  assert.equal(r.buttons.open.enabled, false);
  assert.equal(r.buttons.pickup.enabled, false);
  assert.equal(r.buttons.launch.enabled, false);
  assert.deepEqual(noticesOf(r), ["File is gone. Open unavailable."]);
  assert.equal(r.star.pending, false);
});

test("a moved row says it moved and that its comments came with it; its buttons are a static row's", () => {
  const list = freshList();
  reviewIn(list, "r_mounted")["moved"] = true;
  const r = row("r_mounted", list);
  assert.deepEqual(noticesOf(r), ["Moved from a worktree that is gone. Your comments came with it."]);
  assert.equal(r.buttons.open.enabled, true);
  assert.equal(r.buttons.launch.enabled, true);
});

test("a worktree row says the main repository's copy will open", () => {
  const r = row("r_wt_gone");
  assert.deepEqual(noticesOf(r), ["The worktree is gone. An agent will open the main repository's copy, which may differ from what you reviewed."]);
  assert.equal(r.buttons.open.enabled, true);
});

test("a worktree row Open can open says it shows the main copy read-only", () => {
  const list = freshList();
  reviewIn(list, "r_wt_gone")["openable"] = "yes";
  const r = row("r_wt_gone", list);
  assert.deepEqual(noticesOf(r), ["The worktree is gone. Open shows the main repository's copy, read-only, which may differ from what you reviewed."]);
  assert.equal(r.buttons.open.enabled, true);
});

test("a via-agent row with an agent can be opened through the agent", () => {
  const r = row("r_dev");
  assert.equal(r.buttons.open.enabled, true);
  assert.deepEqual(noticesOf(r), [TEXT.DEV_SERVER_NO_HANDOFF]);
});

test("a via-agent row with no agent has Open disabled and offers the hand-off message", () => {
  const list = freshList();
  list.attached = null;
  const r = row("r_dev", list);
  assert.equal(r.buttons.open.enabled, false);
  assert.deepEqual(noticesOf(r), ["Needs an agent to reopen. No agent is attached.", TEXT.DEV_SERVER_NO_HANDOFF]);
  assert.equal(r.offerHandoff, true);
});

test("a worktree row with no agent carries both wordings", () => {
  const list = freshList();
  list.attached = null;
  assert.deepEqual(texts(list, "r_wt_gone"), [
    "The worktree is gone. An agent will open the main repository's copy, which may differ from what you reviewed.",
    "Needs an agent to reopen. No agent is attached."
  ]);
});

test("a lone legacy row says Pick this up brings its old comments along", () => {
  assert.ok(texts(freshList(), "r_legacy").includes(TEXT.LEGACY_PICKUP));
  assert.match(TEXT.LEGACY_PICKUP, /old comments/);
  assert.doesNotMatch(TEXT.LEGACY_PICKUP, /new review/);
});

test("a legacy row's Launch is off with its reason, and its note offers no message", () => {
  const list = freshList();
  reviewIn(list, "r_legacy")["request"] = { id: "q", action: "launch", state: "expired", at: "", by_name: null };
  const r = row("r_legacy", list);
  assert.deepEqual([r.buttons.launch.enabled, r.buttons.launch.reason, r.buttons.pickup.enabled], [false, TEXT.LAUNCH_NO_SESSION_LEGACY, true]);
  assert.equal(r.note?.copyHandoff, false);
});

test("each row has one Hand to agent menu, closed until opened", () => {
  const closed = row("r_mounted").buttons.handTo;
  assert.deepEqual(closed, { enabled: true, busy: false, reason: null, expanded: false });
  const state = withMenu(okState(), "r_mounted");
  assert.equal(row("r_mounted", freshList(), state).buttons.handTo?.expanded, true);
  assert.equal(row("r_stale", freshList(), state).buttons.handTo?.expanded, false);
  assert.equal(withMenu(state, null).menu, null);
});

test("the menu is busy while a pick-up or launch waits", () => {
  assert.equal(row("r_brief").buttons.handTo?.busy, true);
  assert.equal(row("r_mounted").buttons.handTo?.busy, false);
});

test("Hand to agent is hidden where the attached agent already watches the session", () => {
  assert.equal(row("r_old4").buttons.handTo, null);
  assert.notEqual(row("r_mounted").buttons.handTo, null);
});

test("Hand to agent is disabled with a reason on a dev-server row", () => {
  const r = row("r_dev");
  assert.equal(r.buttons.handTo?.enabled, false);
  assert.equal(r.buttons.pickup.enabled, false);
  assert.equal(r.buttons.launch.enabled, false);
  assert.equal(r.buttons.handTo.reason, "An app's dev server serves this page, so no agent can take it from here. Start the dev server and open the page yourself.");
  assert.ok(noticesOf(r).includes(r.buttons.handTo.reason), "the reason is on the row, not only in a tooltip");
});

test("a renamed row shows the reviewer's name first and the original under it", () => {
  const list = freshList();
  reviewIn(list, "r_brief")["custom_name"] = "Coach brief v2";
  const name = row("r_brief", list).name;
  assert.deepEqual(name, { text: "Coach brief v2", original: "Feature Brief: Coach Activity", renamed: true, editing: null });
  assert.equal(row("r_brief").name.renamed, false);
});

test("an empty name clears back to the original", () => {
  const list = freshList();
  reviewIn(list, "r_brief")["custom_name"] = "Coach brief v2";
  const name = row("r_brief", list, beginRename(okState(), { kind: "review", review: "r_brief" }, "   ")).name;
  assert.deepEqual([name.text, name.renamed], ["Feature Brief: Coach Activity", false]);
});

test("a rename equal to the original name shows no second, identical name", () => {
  const list = freshList();
  reviewIn(list, "r_brief")["custom_name"] = "Feature Brief: Coach Activity";
  assert.equal(row("r_brief", list).name.renamed, false);
});

test("a row's second line is the document's path from its project root", () => {
  assert.equal(row("r_brief").path, "docs/brief.html");
  assert.equal(row("r_shared").path, "~/loose/shared.html");
  assert.equal(row("r_old2").path, "old-pages");
  assert.equal(row("r_badmeta", freshList(), shownMissing()).path, "");
});

test("the path from the project root is never shortened, with the whole ~ path as its tooltip", () => {
  const list = freshList();
  const path = "docs/features/20260921.01_briefing_app/deep/deeper/04_progress_briefing_app.md";
  Object.assign(reviewIn(list, "r_brief"), {
    project_path: path,
    path_hint: "~/Documents/workspace/demo/docs/features/20260921.01_briefing_app/deep/deeper",
    file: "04_progress_briefing_app.md"
  });
  const built = row("r_brief", list);
  assert.equal(built.path, path);
  assert.equal(built.pathTitle, "~/Documents/workspace/demo/" + path);
});

test("with no project_path from the helper it falls back to the whole ~ path", () => {
  const list = freshList();
  delete reviewIn(list, "r_brief")["project_path"];
  assert.equal(row("r_brief", list).path, "~/projects/alpha/docs/brief.html");
});

test("a row with a stable address links to it, and another address is no link", () => {
  assert.equal(row("r_spec").address?.text, "projects.beta.specs.lahe.localhost:1483/spec.html");
  const list = freshList();
  for (const address of [null, "http://evil.test/x.html", "javascript:alert(1)"]) {
    reviewIn(list, "r_brief")["address"] = address;
    assert.equal(row("r_brief", list).address, null, String(address));
  }
});
