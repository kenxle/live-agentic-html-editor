/*
 * read-when: Adding a file under src or changing the order the layer bundle is built in.
 */

// The file manifest: one owner per file, and the bundle's load order.
//
// Owner: 0A-kernel, and FROZEN AT CP0. Read by scripts/build-layer.js,
// scripts/lint.js (the completeness check), and every builder who needs to know
// whether a file is theirs. A change to this file goes through the
// orchestrator.
//
// This is the plan's ownership table as code. Three jobs.
//
// 1. ONE OWNER PER FILE. Four builders work in parallel in every phase and the
//    merge is the expensive part. A file with two owners is a conflict every
//    time both touch it; a file with none is a thing nobody built. A builder
//    who needs a file they do not own asks the orchestrator rather than editing
//    it, or the change goes in a file they do own.
//
// 2. THE LOAD ORDER. The library ships as one built file that a page loads
//    with one script line (D1). An old file reads its dependencies off the
//    namespace when it loads, so order is dependency order: a file may only
//    use a namespace entry a file above it already registered.
//
//    During the TypeScript migration an entry may name a converted module (a
//    path ending in .ts). It is an ES module and does not register itself, so
//    it carries `registers`, the namespace names its old file used, and the
//    build registers it under each of them at this same place in the order.
//    When several modules back one name, `modules` lists them all, `path`
//    first, and the build registers one object holding all their exports.
//    See scripts/build-layer.js.
//
// 3. THE FILES THAT DO NOT EXIST YET. Entries carrying `planned: true` name a
//    file a later task creates. They are here because the ownership question
//    has to have an answer BEFORE the file exists, which is the whole reason
//    two tasks stopped implicitly claiming the same work. The build script
//    skips them until they land.
//
// Bundling is development tooling, not a runtime dependency: a user clones
// the repo and adds the built file to a page. The built artifact is committed,
// which is only safe because the gate checks it is current. BUILDERS NEVER
// COMMIT dist/; the orchestrator rebuilds it once at each checkpoint.
//
// Node-only. Not part of the bundle it describes.

"use strict";

// The order is the load order. Do not sort this list.
var LAYER_FILES = [
  // --- the shared kernel ---------------------------------------------------
  {
    path: "src/contract/markers.ts",
    owner: "TypeScript C1",
    registers: ["markers"],
    why: "the one spelling of 'this node is ours'. Nothing above it; it depends on nothing"
  },
  {
    path: "src/domain/text.ts",
    owner: "TypeScript C2",
    registers: ["normalize"],
    modules: [
      "src/domain/text.ts",
      "src/domain/html-syntax.ts",
      "src/domain/formatting.ts",
      "src/domain/clean-markup.ts",
      "src/domain/embedded-value.ts",
      "src/domain/block-text.ts",
      "src/domain/comparison.ts",
      "src/domain/run-blocks.ts",
      "src/domain/run-match.ts"
    ],
    why: "the one normalizer, both comparison modes, in nine modules registered as one name. Needs markers for cleanMarkup"
  },
  {
    path: "src/contract/failures.ts",
    owner: "TypeScript C1",
    registers: ["failures"],
    why: "the failure code enum. Depends on nothing"
  },
  {
    path: "src/contract/style-rules.ts",
    owner: "TypeScript C1",
    registers: ["styleRules"],
    why: "the style id pattern, hex colour rule and name limits, spelled once for the service and the layer. Depends on nothing"
  },
  {
    path: "src/contract/record.ts",
    owner: "TypeScript C3",
    registers: ["record"],
    modules: [
      "src/contract/record.ts",
      "src/contract/field-class.ts",
      "src/contract/run-limits.ts",
      "src/contract/choice.ts",
      "src/contract/item-check.ts",
      "src/domain/mint.ts",
      "src/domain/page-identity.ts",
      "src/domain/stamp-source.ts",
      "src/domain/item-revisions.ts",
      "src/domain/item-status.ts",
      "src/domain/tool-round.ts",
      "src/domain/thread.ts",
      "src/domain/page-check.ts",
      "src/domain/reply-unread.ts",
      "src/domain/accepted-page-texts.ts",
      "src/domain/subject.ts",
      "src/domain/change-text.ts",
      "src/domain/revert.ts",
      "src/domain/run-record.ts",
      "src/domain/run-check.ts",
      "src/domain/proofread.ts",
      "src/domain/choice-state.ts"
    ],
    why: "the record: its shape, the field classes, the run limits, the choice grammar and the rules every surface runs on a record, in twenty-two modules registered as one name. Needs normalize"
  },
  {
    path: "src/domain/lifecycle.ts",
    owner: "TypeScript C5",
    registers: ["lifecycle"],
    why: "the four states, who may move an item between them, and what one reply does to one. Needs record"
  },
  {
    path: "src/browser/review-layer/storage/merge.ts",
    owner: "TypeScript C5",
    registers: ["merge"],
    why: "D5's merge rule: browser wins on content, store wins on lifecycle per rev. Needs record"
  },
  {
    path: "src/browser/review-layer/anchoring/regions.ts",
    owner: "TypeScript C5",
    registers: ["regions"],
    why: "region label rules, and the lost state a failed mint leaves. Needs normalize"
  },
  {
    path: "src/browser/review-layer/anchoring/uniqueness.ts",
    owner: "TypeScript C5",
    registers: ["uniqueness"],
    why: "D9's predicate, no tunable number. Needs normalize"
  },
  {
    path: "src/domain/gestures.ts",
    owner: "TypeScript C1",
    registers: ["gestures"],
    why: "D3's gesture vocabulary. Depends on nothing"
  },
  {
    path: "src/browser/review-layer/editing/write-epoch.ts",
    owner: "TypeScript C1",
    registers: ["epoch"],
    why: "the write-epoch rule that stops replay retriggering replay. Depends on nothing"
  },
  {
    path: "src/domain/elapsed.ts",
    owner: "TypeScript S0c",
    registers: ["elapsed"],
    why: "the one wording for how long something has been going on. Helper and rail both say it. Depends on nothing"
  },
  {
    path: "src/contract/protocol.ts",
    owner: "TypeScript C4",
    registers: ["protocol"],
    why: "routes, headers, the per-review token, error shapes, the event and reply lines, the script tag and the agent commands, from seventeen modules in src/contract. Its error body takes the failure table from failures.ts"
  },
  {
    path: "src/domain/review-json.ts",
    owner: "TypeScript C5",
    registers: ["review_format"],
    modules: [
      "src/domain/review-json.ts",
      "src/domain/review-text.ts",
      "src/domain/review-bounds.ts",
      "src/domain/review-pages.ts"
    ],
    why: "the review.json projection and the copy and export text, in four modules registered as one name. In the bundle because copy and export must produce the same text with no helper (R10). Needs record, normalize and gestures"
  },

  // --- the library ---------------------------------------------------------
  {
    path: "src/browser/review-layer/listeners.ts",
    owner: "TypeScript B1",
    registers: ["listeners"],
    why: "the listener registry. Everything that binds a handler goes through it, so it loads early"
  },
  {
    path: "src/browser/review-layer/anchoring/selection.ts",
    owner: "TypeScript B1",
    registers: ["selection"],
    why: "reading the live page's caret and selection, and the one caret move"
  },
  {
    path: "src/browser/review-layer/anchoring/blocks.ts",
    owner: "TypeScript B1",
    registers: ["blocks"],
    modules: ["src/browser/review-layer/anchoring/blocks.ts", "src/browser/review-layer/anchoring/block-build.ts"],
    why: "the leaf walk, the insert point, the editing host, a record's run, and building or retagging a block, in two modules registered as one name. Needs markers and normalize; loads before anchor.js, so callers pass the anchor in"
  },
  {
    path: "src/browser/review-layer/storage/store.ts",
    owner: "TypeScript B2",
    registers: ["store"],
    why: "browser storage, synchronous on every keystroke, keyed by review id: records, outbox, delivery marks, preferences, chips, follow-up drafts and the one-window claim, in twelve modules of storage/. Needs protocol, record, failures and elapsed, which it imports"
  },
  {
    path: "src/browser/review-layer/anchoring/anchor.ts",
    owner: "TypeScript B3",
    registers: ["anchor"],
    modules: [
      "src/browser/review-layer/anchoring/anchor.ts",
      "src/browser/review-layer/anchoring/mint-reference.ts",
      "src/browser/review-layer/anchoring/describe.ts",
      "src/browser/review-layer/anchoring/element-readers.ts",
      "src/browser/review-layer/anchoring/page-tree.ts",
      "src/browser/review-layer/anchoring/reading-session.ts",
      "src/browser/review-layer/anchoring/reference.ts"
    ],
    why: "mint, resolve and describe, in seven modules registered as one name. Pure, no DOM ownership"
  },
  {
    path: "src/browser/review-layer/anchoring/pointing.ts",
    owner: "TypeScript B4",
    registers: ["pointing"],
    why: "where a comment points when its words are gone. Never reachable from a write"
  },
  {
    path: "src/browser/review-layer/protection/protect.ts",
    owner: "TypeScript B5",
    registers: ["protect"],
    modules: [
      "src/browser/review-layer/protection/protect.ts",
      "src/browser/review-layer/protection/page-guard.ts",
      "src/browser/review-layer/protection/morph-frameworks.ts",
      "src/browser/review-layer/protection/region-key.ts"
    ],
    why: "the three protection layers for the one open edit: cooperative skip, pre-morph veto, snapshot and restore, in four modules registered as one name. Replay subscribes to its releases"
  },
  {
    path: "src/browser/review-layer/protection/highlight.ts",
    owner: "TypeScript B4",
    registers: ["highlight"],
    modules: [
      "src/browser/review-layer/protection/highlight.ts",
      "src/browser/review-layer/protection/highlight-names.ts",
      "src/browser/review-layer/protection/surface-names.ts",
      "src/browser/review-layer/protection/whole-paint.ts",
      "src/browser/review-layer/protection/passing-marks.ts",
      "src/browser/review-layer/protection/typing-fence.ts",
      "src/browser/review-layer/rail/send-button.ts",
      "src/browser/review-layer/rail/locked-controls.ts"
    ],
    why: "Custom Highlight API registration, the one page-level stylesheet (D8's named exception), Lahe's one host, and what a Send button and a locked field say, in eight modules registered as one name"
  },
  {
    path: "src/browser/review-layer/rail/style-switch.ts",
    owner: "TypeScript B2",
    registers: ["styleSwitch"],
    modules: [
      "src/browser/review-layer/rail/style-switch.ts",
      "src/browser/review-layer/rail/style-panel.ts",
      "src/browser/review-layer/rail/style-request.ts"
    ],
    why: "the document style switch: style-switch.ts puts the page's preview together, style-panel.ts holds the dropdown's words and rows, style-request.ts the note to the agent; needs contract/style-rules, contract/markers and domain/item-status"
  },
  {
    path: "src/browser/review-layer/rail/rail.ts",
    owner: "TypeScript B6c",
    registers: ["overlay"],
    modules: [
      "src/browser/review-layer/rail/rail.ts",
      "src/browser/review-layer/rail/rail-names.ts",
      "src/browser/review-layer/rail/status-words.ts",
      "src/browser/review-layer/rail/card-words.ts",
      "src/browser/review-layer/rail/run-summary.ts",
      "src/browser/review-layer/rail/choice-answer.ts",
      "src/browser/review-layer/rail/time-words.ts",
      "src/browser/review-layer/rail/card-place.ts",
      "src/browser/review-layer/rail/turn.ts",
      "src/browser/review-layer/rail/head-words.ts",
      "src/browser/review-layer/rail/icons.ts",
      "src/browser/review-layer/rail/end-review-words.ts",
      "src/browser/review-layer/rail/rail-width.ts",
      "src/browser/review-layer/rail/toast-swipe.ts",
      "src/browser/review-layer/rail/pane-search.ts",
      "src/browser/review-layer/rail/send-button.ts",
      "src/browser/review-layer/rail/locked-controls.ts"
    ],
    why: "the panel beside the page: rail.ts makes it from its pieces, the other sixteen are the words, rules and names the tabs, sync and index.js read. Tab contents live elsewhere. Needs highlight's surface, store, failures, record and gestures"
  },
  {
    path: "src/browser/review-layer/rail/tabs/active.ts",
    owner: "TypeScript B7b",
    registers: ["tabActive"],
    why: "Active tab contents"
  },
  {
    path: "src/browser/review-layer/rail/tabs/done.ts",
    owner: "TypeScript B8b",
    registers: ["tabDone"],
    why: "Done tab contents: what an agent's answer does to a card, and what the card then shows"
  },
  {
    path: "src/browser/review-layer/rail/tabs/edits.ts",
    owner: "TypeScript B7b",
    registers: ["tabEdits"],
    why: "Hand-edit rows inside rail cards"
  },
  {
    path: "src/browser/review-layer/rail/conflict-toast.ts",
    owner: "TypeScript B1",
    registers: ["conflictToast"],
    why: "when a replay collision is news, the one toast that says so, and where pressing it goes. Needs nothing; handed the rail and replay"
  },
  {
    path: "src/browser/review-layer/review/export.ts",
    owner: "TypeScript B1",
    registers: ["exporter", "export"],
    why: "copy and export, calling the one human-readable formatter"
  },
  {
    path: "src/browser/review-layer/review/sync/sync.ts",
    owner: "TypeScript B9c",
    registers: ["sync"],
    modules: [
      "src/browser/review-layer/review/sync/sync.ts",
      "src/browser/review-layer/review/sync/attention.ts",
      "src/browser/review-layer/review/sync/requests.ts",
      "src/browser/review-layer/review/sync/item-events.ts",
      "src/browser/review-layer/review/sync/refusals.ts",
      "src/browser/review-layer/review/sync/claim-answer.ts",
      "src/browser/review-layer/review/sync/connection-words.ts",
      "src/browser/review-layer/review/sync/post-plan.ts",
      "src/browser/review-layer/review/sync/poster.ts",
      "src/browser/review-layer/review/sync/connection-judge.ts",
      "src/browser/review-layer/review/sync/connection.ts",
      "src/browser/review-layer/review/sync/storage-status.ts",
      "src/browser/review-layer/review/sync/reply-poll.ts",
      "src/browser/review-layer/review/sync/held-records.ts",
      "src/browser/review-layer/review/sync/window-hold.ts",
      "src/browser/review-layer/review/sync/page-leaving.ts",
      "src/browser/review-layer/review/reload/tab-memory.ts",
      "src/browser/review-layer/review/reload/block-scan.ts",
      "src/browser/review-layer/review/reload/changed-blocks.ts",
      "src/browser/review-layer/review/reload/reading-place.ts",
      "src/browser/review-layer/review/reload/steady-page.ts",
      "src/browser/review-layer/review/reload/rail-marker.ts",
      "src/browser/review-layer/review/reload/page-version.ts",
      "src/browser/review-layer/review/reload/page-reloader.ts",
      "src/browser/review-layer/review/reload/owed-scan.ts"
    ],
    why: "how the page talks to the server: posting, the poll, the window, the connection, and reloading a rebuilt page, in twenty-five modules registered as one name. Needs the rail's words and the store, which it imports"
  },
  {
    path: "src/browser/review-layer/review/choices.ts",
    owner: "TypeScript B1",
    registers: ["choices"],
    why: "arm choice groups on a document page, mint a press, raise the refusal chip. Needs gestures, record, store, overlay, sync"
  },
  {
    path: "src/browser/review-layer/review/comments.ts",
    owner: "TypeScript B10b",
    registers: ["comments"],
    modules: [
      "src/browser/review-layer/review/comments.ts",
      "src/browser/review-layer/review/comment-target.ts",
      "src/browser/review-layer/review/selection-pill.ts",
      "src/browser/review-layer/review/pill-offer.ts"
    ],
    why: "comment boxes, the pill, element-pick mode, card notes and the untethered note. Needs record, anchor, store and highlight"
  },
  {
    path: "src/browser/review-layer/editing/edit-records.ts",
    owner: "TypeScript B11a",
    registers: ["editRules"],
    modules: [
      "src/browser/review-layer/editing/edit-records.ts",
      "src/browser/review-layer/editing/edit-session.ts",
      "src/browser/review-layer/editing/edit-record.ts",
      "src/browser/review-layer/editing/run-fields.ts",
      "src/browser/review-layer/editing/moved-words.ts",
      "src/browser/review-layer/editing/size-limit.ts",
      "src/browser/review-layer/editing/draft-clock.ts",
      "src/browser/review-layer/editing/edit-origin.ts",
      "src/browser/review-layer/editing/record-finder.ts",
      "src/browser/review-layer/editing/take-back.ts",
      "src/browser/review-layer/editing/key-rules.ts",
      "src/browser/review-layer/editing/step-history.ts",
      "src/browser/review-layer/editing/open-blocks.ts",
      "src/browser/review-layer/editing/edit-caret.ts",
      "src/browser/review-layer/editing/block-reading.ts",
      "src/browser/review-layer/editing/block-writes.ts",
      "src/browser/review-layer/editing/block-types.ts",
      "src/browser/review-layer/editing/format-words.ts"
    ],
    why: "the words and the records of an edit, for editing.js: what is stored, when, where a record is, and taking one back; and writing on the page: what each key means, the edit's own undo, its blocks and caret, and every write to them"
  },
  {
    path: "src/browser/review-layer/editing/edit-bar.ts",
    owner: "TypeScript B11c",
    registers: ["editView"],
    modules: [
      "src/browser/review-layer/editing/edit-bar.ts",
      "src/browser/review-layer/editing/edit-words.ts",
      "src/browser/review-layer/editing/edit-styles.ts",
      "src/browser/review-layer/editing/bar-place.ts",
      "src/browser/review-layer/editing/nearby-text.ts",
      "src/browser/review-layer/editing/page-room.ts",
      "src/browser/review-layer/editing/type-menu.ts",
      "src/browser/review-layer/editing/edit-frame.ts",
      "src/browser/review-layer/editing/gap-finder.ts",
      "src/browser/review-layer/editing/write-here-line.ts",
      "src/browser/review-layer/editing/writing-aids.ts"
    ],
    why: "what an open edit draws, for editing.js: its words and styles, the bar and its menu, the frame, \"+ Write here\", the placeholder, the screen reader line and the room below the page"
  },
  {
    path: "src/layer/editing.js",
    owner: "2A",
    why: "per-block edit state into records. Needs selection, anchor, store, overlay"
  },
  {
    path: "src/browser/review-layer/rail/zoom.ts",
    owner: "TypeScript B7a",
    registers: ["zoom"],
    modules: ["src/browser/review-layer/rail/zoom.ts", "src/browser/review-layer/rail/zoom-rules.ts"],
    why: "the magnifier button on graphs and large images, and the full-screen zoom and pan view it opens. Needs listeners, markers and highlight's surface; index.js hands it the editing, pick mode and presenting gates"
  },
  {
    path: "src/browser/review-layer/review/replay.ts",
    owner: "TypeScript B5",
    registers: ["replay"],
    modules: [
      "src/browser/review-layer/review/replay.ts",
      "src/browser/review-layer/review/replay-context.ts",
      "src/browser/review-layer/review/settling.ts",
      "src/browser/review-layer/review/mutation-gate.ts",
      "src/browser/review-layer/review/record-compare.ts",
      "src/browser/review-layer/review/split-region.ts",
      "src/browser/review-layer/review/conflicts.ts",
      "src/browser/review-layer/review/conflict-answer.ts",
      "src/browser/review-layer/review/apply-record.ts",
      "src/browser/review-layer/review/page-check.ts"
    ],
    why: "putting the reviewer's words back after a redraw: when a pass runs, the four-way compare, conflicts and the page check, in ten modules registered as one name. Subscribes to protect's releases"
  },
  {
    path: "src/browser/review-layer/boot/inject.ts",
    owner: "2D",
    registers: ["inject"],
    why: "remount, route detection, CSP refusal. Needs listeners and replay"
  },
  {
    path: "src/browser/review-layer/boot/script-config.ts",
    owner: "TypeScript B12",
    registers: ["bootRules"],
    modules: [
      "src/browser/review-layer/boot/script-config.ts",
      "src/browser/review-layer/boot/frame-rule.ts",
      "src/browser/review-layer/boot/this-page.ts",
      "src/browser/review-layer/storage/page-store.ts",
      "src/browser/review-layer/review/record-book.ts",
      "src/browser/review-layer/review/after-save.ts",
      "src/browser/review-layer/boot/access.ts",
      "src/browser/review-layer/boot/reader-activity.ts",
      "src/browser/review-layer/rail/rail-chords.ts",
      "src/browser/review-layer/rail/style-desk.ts",
      "src/browser/review-layer/review/review-ends.ts",
      "src/browser/review-layer/review/show-place.ts",
      "src/browser/review-layer/review/reload/changed-marks.ts",
      "src/browser/review-layer/review/check-once.ts",
      "src/browser/review-layer/boot/old-address.ts",
      "src/browser/review-layer/boot/reader-place.ts",
      "src/browser/review-layer/boot/surface-keeper.ts",
      "src/browser/review-layer/boot/loading.ts",
      "src/browser/review-layer/boot/page-breath.ts",
      "src/browser/review-layer/rail/cards-by-name.ts"
    ],
    why: "the rules index.js follows as it starts and joins the parts, registered as one name. Read by index.js only"
  },
  {
    path: "src/layer/index.js",
    owner: "2D",
    why: "boots the library. Last, because it calls into everything"
  }
];

// Files that are NOT in the bundle, listed so the ownership question has an
// answer for every file in src/.
var NON_BUNDLE_FILES = [
  { path: "src/shared/contracts.js", owner: "0A-kernel", why: "Node-side barrel re-export. Nothing is defined in it" },
  { path: "src/shared/manifest.js", owner: "0A-kernel, FROZEN at CP0", why: "Node only. This file" },

  { path: "src/server/rendering/lahe_render.lua", owner: "TypeScript SV1", why: "the pandoc filter pandoc.ts renders through; lint compiles it with luac or pandoc's own Lua" }
];

// The Library page's file, LIBRARY_OUTPUT, in load order. The helper serves it
// through catalog.asset. It is built exactly as the layer is, so an entry here
// may name a converted module with `registers` (and `modules`) too.
//
var CATALOG_PAGE = [
  {
    path: "src/browser/library-page/main.ts",
    registers: [],
    owner: "Library 2.2",
    why: "the Library page script, which imports everything else the page needs; nothing on that page reads the shared namespace"
  }
];

// The TypeScript migration's one-line forwarders. Each stays at an old path
// that unconverted callers still require, and holds only
// `module.exports = require("<new path>.ts")`, or, for a module the browser
// also loads, `Object.assign({}, require(...))`, an ordinary object old code may
// write to, as in the bundle. The .ts file it points at is
// owned by its folder, not by this manifest; a browser module is also listed
// in LAYER_FILES, for its place in the bundle. Removed in the finishing slice.
var FORWARDERS = [
  {
    path: "src/cli/index.js",
    owner: "TypeScript CLI-6",
    why: "forwards to src/cli/main.ts for the tests"
  },
  {
    path: "src/cli/commands/add.js",
    owner: "TypeScript CLI-6",
    why: "forwards to add.ts beside it for the tests"
  },
  {
    path: "src/cli/commands/hook.js",
    owner: "TypeScript CLI-6",
    why: "forwards to hook.ts beside it for the tests"
  },
  {
    path: "src/cli/commands/install.js",
    owner: "TypeScript CLI-6",
    why: "forwards to install.ts beside it for the tests"
  },
  {
    path: "src/cli/commands/library.js",
    owner: "TypeScript CLI-6",
    why: "forwards to library.ts beside it for the tests"
  },
  {
    path: "src/cli/commands/menubar.js",
    owner: "TypeScript CLI-6",
    why: "forwards to menubar.ts beside it for the tests"
  },
  {
    path: "src/cli/commands/monitor.js",
    owner: "TypeScript CLI-6",
    why: "forwards to monitor.ts beside it for the tests"
  },
  {
    path: "src/cli/commands/reply.js",
    owner: "TypeScript CLI-6",
    why: "forwards to reply.ts beside it for the tests"
  },
  {
    path: "src/cli/commands/review.js",
    owner: "TypeScript CLI-6",
    why: "forwards to review.ts beside it for the tests"
  },
  {
    path: "src/cli/commands/serve.js",
    owner: "TypeScript CLI-6",
    why: "forwards to serve.ts beside it for the tests"
  },
  {
    path: "src/cli/commands/session.js",
    owner: "TypeScript CLI-6",
    why: "forwards to session.ts beside it for the tests"
  },
  {
    path: "src/cli/commands/status.js",
    owner: "TypeScript CLI-6",
    why: "forwards to status.ts beside it for the tests"
  },
  {
    path: "src/cli/commands/style.js",
    owner: "TypeScript CLI-6",
    why: "forwards to style.ts beside it for the tests"
  },
  {
    path: "src/cli/commands/write.js",
    owner: "TypeScript CLI-6",
    why: "forwards to write.ts beside it for the tests"
  },
  {
    path: "src/cli/codex_monitor.js",
    owner: "TypeScript CLI-6",
    why: "the old path of the Codex watcher, which runs from src/cli/watch/codex-worker.ts"
  },
  {
    path: "src/cli/ask_helper.js",
    owner: "TypeScript CLI-1",
    why: "forwards to ask-server.ts and find-server.ts of src/cli/server/ for the tests"
  },
  {
    path: "src/layer/inject.js",
    owner: "TypeScript B11e",
    why: "forwards to src/browser/review-layer/boot/inject.ts for index.js in Node"
  },
  {
    path: "src/layer/tab_active.js",
    owner: "TypeScript B7b",
    why: "forwards to rail/tabs/active.ts for index.js in Node"
  },
  {
    path: "src/layer/tab_done.js",
    owner: "TypeScript B8b",
    why: "forwards to rail/tabs/done.ts for index.js in Node"
  },
  {
    path: "src/layer/tab_edits.js",
    owner: "TypeScript B7b",
    why: "forwards to rail/tabs/edits.ts for index.js in Node"
  },
  {
    path: "src/service/routes.js",
    owner: "TypeScript SV5b",
    why: "forwards to the router and route-matching modules of src/server/http/"
  },
  {
    path: "src/layer/comments.js",
    owner: "TypeScript B10b",
    why: "forwards to the comment modules of src/browser/review-layer/review/ for editing.js in Node"
  },
  {
    path: "src/service/addresses.js",
    owner: "TypeScript SV2",
    why: "forwards to src/server/sites/addresses.ts for the helper"
  },
  {
    path: "src/service/static_servers.js",
    owner: "TypeScript SV2",
    why: "forwards to the static-servers and folder-pages modules of src/server/sites/"
  },
  {
    path: "src/service/self_stop.js",
    owner: "TypeScript SV2",
    why: "forwards to the state-id and self-stop modules of src/server/system/"
  },
  {
    path: "src/service/review_writer.js",
    owner: "TypeScript SV2",
    why: "forwards to src/server/store/review-writer.ts for the projection"
  },
  {
    path: "src/service/wake_feed.js",
    owner: "TypeScript SV2",
    why: "forwards to src/server/sessions/wake-feed.ts for agent_sessions, routes and the commands"
  },
  {
    path: "src/service/log.js",
    owner: "TypeScript SV2",
    why: "forwards to the helper-log and event-log modules of src/server/store/"
  },
  {
    path: "src/layer/catalog/view_model.js",
    owner: "TypeScript B13",
    why: "forwards to the src/browser/library-page/ modules that hold the Library page's rules, for tests that are still JavaScript"
  },
  {
    path: "src/layer/listeners.js",
    owner: "TypeScript B1",
    why: "forwards to src/browser/review-layer/listeners.ts, for the layer's Node branches and tests"
  },
  {
    path: "src/layer/selection.js",
    owner: "TypeScript B1",
    why: "forwards to src/browser/review-layer/anchoring/selection.ts, for the layer's Node branches and tests"
  },
  {
    path: "src/layer/blocks.js",
    owner: "TypeScript B1",
    why: "forwards to the two src/browser/review-layer/anchoring/block*.ts modules, for the layer's Node branches and tests"
  },
  {
    path: "src/layer/pointing.js",
    owner: "TypeScript B4",
    why: "forwards to src/browser/review-layer/anchoring/pointing.ts, for the layer's Node branches and tests"
  },
  {
    path: "src/layer/protect.js",
    owner: "TypeScript B5",
    why: "forwards to the four registered modules of protection/, for the layer's Node branches and tests; loads replay too, which listens for a released edit"
  },
  {
    path: "src/layer/replay.js",
    owner: "TypeScript B5",
    why: "forwards to the ten registered modules of review/ that make up replay, for the layer's Node branches and tests"
  },
  {
    path: "src/layer/highlight.js",
    owner: "TypeScript B4",
    why: "forwards to the eight registered modules of protection/ and rail/, for the layer's Node branches and tests"
  },
  {
    path: "src/layer/sync.js",
    owner: "TypeScript B9c",
    why: "forwards to the twenty-five registered modules of review/sync/ and review/reload/"
  },
  {
    path: "src/layer/reload_parts.js",
    owner: "TypeScript B9c",
    why: "an empty stub that nothing loads; delete the file and this entry together"
  },
  {
    path: "src/layer/overlay.js",
    owner: "TypeScript B6c",
    why: "forwards to the seventeen registered modules of rail/ that make up the rail, for the layer's Node branches and tests"
  },
  {
    path: "src/layer/sync_parts.js",
    owner: "TypeScript B9c",
    why: "an empty stub that nothing loads; delete the file and this entry together"
  },
  {
    path: "src/layer/rail_parts.js",
    owner: "TypeScript B6c",
    why: "empty: overlay.js was its last reader. To delete at cleanup, with this entry"
  },
  {
    path: "src/layer/zoom.js",
    owner: "TypeScript B7a",
    why: "forwards to the two registered modules of rail/, for index.js and the tests in Node"
  },
  {
    path: "src/layer/conflict_toast.js",
    owner: "TypeScript B1",
    why: "forwards to src/browser/review-layer/rail/conflict-toast.ts, for the layer's Node branches"
  },
  {
    path: "src/layer/anchor.js",
    owner: "TypeScript B3",
    why: "forwards to the seven registered modules of src/browser/review-layer/anchoring/, for the layer's Node branches and tests"
  },
  {
    path: "src/layer/store.js",
    owner: "TypeScript B2",
    why: "forwards to src/browser/review-layer/storage/store.ts, for the layer's Node branches, the scripts and tests"
  },
  {
    path: "src/layer/style_switch.js",
    owner: "TypeScript B2",
    why: "forwards to the three rail/style-*.ts modules, for the layer's Node branches and tests"
  },
  {
    path: "src/layer/export.js",
    owner: "3C",
    why: "forwards to src/browser/review-layer/review/export.ts, for the layer's Node branches and tests"
  },
  {
    path: "src/shared/lifecycle.js",
    owner: "TypeScript C5",
    why: "forwards to src/domain/lifecycle.ts, for the service and tests"
  },
  {
    path: "src/shared/merge.js",
    owner: "TypeScript C5",
    why: "forwards to src/browser/review-layer/storage/merge.ts, for the layer's Node branches and tests"
  },
  {
    path: "src/shared/regions.js",
    owner: "TypeScript C5",
    why: "forwards to src/browser/review-layer/anchoring/regions.ts, for the layer's Node branches and tests"
  },
  {
    path: "src/shared/uniqueness.js",
    owner: "TypeScript C5",
    why: "forwards to src/browser/review-layer/anchoring/uniqueness.ts, for the layer's Node branches and tests"
  },
  {
    path: "src/shared/review_format.js",
    owner: "TypeScript C5",
    why: "forwards to the four src/domain/review-*.ts modules, for the service, the CLI, the layer's Node branches and tests"
  },
  {
    path: "src/shared/record_fixtures.js",
    owner: "TypeScript C5",
    why: "forwards to test/support/data/record-fixtures.ts, for tests that are still JavaScript. Not in the bundle"
  },
  {
    path: "src/shared/protocol.js",
    owner: "TypeScript C4",
    why: "forwards to src/contract/protocol.ts, which re-exports the seventeen protocol modules, for the service, the CLI, scripts and tests"
  },
  {
    path: "src/shared/script_line.js",
    owner: "TypeScript S0b",
    why: "forwards to src/server/sites/script-line.ts for add, heal, page_routes and catalog_reader"
  },
  {
    path: "src/shared/elapsed.js",
    owner: "TypeScript S0c",
    why: "forwards to src/domain/elapsed.ts for reviews, store's Node branch and contracts"
  },
  {
    path: "src/shared/markers.js",
    owner: "TypeScript C1",
    why: "forwards to src/contract/markers.ts for normalize, regions, the service's Markdown render and contracts"
  },
  {
    path: "src/shared/failures.js",
    owner: "TypeScript C1",
    why: "forwards to src/contract/failures.ts for protocol, the service's review writer and contracts"
  },
  {
    path: "src/shared/style_rules.js",
    owner: "TypeScript C1",
    why: "forwards to src/contract/style-rules.ts for the service's styles and contracts"
  },
  {
    path: "src/shared/normalize.js",
    owner: "TypeScript C2",
    why: "forwards to the nine modules of src/domain/ that replace it, for the service, the CLI, record, regions, uniqueness and contracts"
  },
  {
    path: "src/shared/record.js",
    owner: "TypeScript C3",
    why: "forwards to the twenty-two modules of src/contract/ and src/domain/ that replace it, for the service, the CLI, lifecycle, merge, review_format and tests"
  },
  {
    path: "src/shared/epoch.js",
    owner: "TypeScript C1",
    why: "forwards to src/browser/review-layer/editing/write-epoch.ts for replay's Node branch and contracts"
  },
  {
    path: "src/shared/gestures.js",
    owner: "TypeScript C1",
    why: "forwards to src/domain/gestures.ts for review_format and contracts"
  },
  {
    path: "src/service/state_dir.js",
    owner: "TypeScript SV1",
    why: "forwards to src/server/store/state-dir.ts, for the service, the CLI, scripts and tests"
  },
  {
    path: "src/service/tab_icon.js",
    owner: "TypeScript SV1",
    why: "forwards to src/server/rendering/tab-icon.ts, for page_routes, markdown, catalog_page and tests"
  },
  {
    path: "src/service/watchers.js",
    owner: "TypeScript SV1",
    why: "forwards to src/server/sessions/watchers.ts, for agent_sessions and tests"
  },
  {
    path: "src/service/name_server.js",
    owner: "TypeScript SV1",
    why: "forwards to src/server/sites/name-server.ts, for addresses and tests"
  },
  {
    path: "src/service/heal.js",
    owner: "TypeScript SV1",
    why: "forwards to src/server/sites/heal.ts, for reviews, page_routes, markdown_links and status"
  },
  {
    path: "src/service/source_stamp.js",
    owner: "TypeScript SV1",
    why: "forwards to src/server/system/source-stamp.ts, for the CLI and tests"
  },
  {
    path: "src/service/login_item.js",
    owner: "TypeScript SV1",
    why: "forwards to the six src/server/system/ modules, for the CLI, the helper and tests"
  },
  {
    path: "src/service/pandoc.js",
    owner: "TypeScript SV1",
    why: "forwards to the three pandoc modules in src/server/rendering/, for markdown.js and tests"
  },
  {
    path: "src/service/markdown_links.js",
    owner: "TypeScript SV2",
    why: "forwards to src/server/sites/home-boundary.ts and src/server/rendering/markdown-links.ts, for the service and tests"
  },
  {
    path: "src/service/styles.js",
    owner: "TypeScript SV2",
    why: "forwards to the four src/server/rendering/style*.ts modules, for the service, the CLI and tests"
  },
  {
    path: "src/service/sites.js",
    owner: "TypeScript SV3",
    why: "forwards to the site registry modules of src/server/sites/, for the service, the CLI, scripts and tests"
  },
  {
    path: "src/service/site_index.js",
    owner: "TypeScript SV3",
    why: "forwards to src/server/sites/site-index.ts, for the service and tests"
  },
  {
    path: "src/service/markdown.js",
    owner: "TypeScript SV3",
    why: "forwards to the Markdown page modules of src/server/rendering/, for the service, the CLI, scripts and tests"
  },
  {
    path: "src/service/summary.js",
    owner: "TypeScript SV6",
    why: "forwards to src/server/menu-bar/summary.ts, with SUMMARY_FILE and LIST_MAX, for the service and tests"
  },
  {
    path: "src/service/menubar.js",
    owner: "TypeScript SV2",
    why: "forwards to the three src/server/menu-bar/ modules, for the service, the CLI, the gate script and tests"
  },
  {
    path: "src/service/auth.js",
    owner: "TypeScript SV3",
    why: "forwards to the auth, catalog-check, site-check and proof modules of src/server/http/, for the service and tests"
  },
  {
    path: "src/service/agent_sessions.js",
    owner: "TypeScript SV3",
    why: "forwards to the five session modules of src/server/sessions/, for the service, the CLI and tests"
  },
  {
    path: "src/service/real_paths.js",
    owner: "TypeScript SV4",
    why: "forwards to src/server/store/real-paths.ts, for tests"
  },
  {
    path: "src/service/review_files.js",
    owner: "TypeScript SV4",
    why: "forwards to src/server/store/review-files.ts, for the service and tests"
  },
  {
    path: "src/service/page_routes.js",
    owner: "TypeScript SV4",
    why: "forwards to the site modules of src/server/sites/, for the service, the CLI and tests"
  },
  {
    path: "src/service/rebuild.js",
    owner: "TypeScript SV4",
    why: "forwards to src/server/sites/rebuild.ts, for the service and tests"
  },
  {
    path: "src/service/review_owners.js",
    owner: "TypeScript SV4",
    why: "forwards to src/server/store/review-owners.ts"
  },
  {
    path: "src/service/projection.js",
    owner: "TypeScript SV4",
    why: "forwards to the projection modules of src/server/store/"
  },
  {
    path: "src/service/replies.js",
    owner: "TypeScript SV4",
    why: "forwards to the reply modules of src/server/store/"
  },
  {
    path: "src/service/handled_check.js",
    owner: "TypeScript SV4",
    why: "forwards to the handled check modules of src/server/store/"
  },
  {
    path: "src/service/catalog_requests.js",
    owner: "TypeScript SV5a",
    why: "forwards to the requests and attach modules of src/server/library/"
  },
  {
    path: "src/service/catalog_store.js",
    owner: "TypeScript SV5a",
    why: "forwards to src/server/library/store.ts"
  },
  {
    path: "src/service/catalog_actions.js",
    owner: "TypeScript SV6",
    why: "forwards to src/server/library/actions.ts"
  },
  {
    path: "src/service/catalog_launch.js",
    owner: "TypeScript SV5a",
    why: "forwards to the launch and launch-handoff modules of src/server/library/"
  },
  {
    path: "src/service/catalog_page.js",
    owner: "TypeScript SV5a",
    why: "forwards to src/server/library/page.ts"
  },
  {
    path: "src/service/catalog_sites.js",
    owner: "TypeScript SV5b",
    why: "forwards to the site-plan and sites modules of src/server/library/"
  },
  {
    path: "src/service/reviews.js",
    owner: "TypeScript SV5b",
    why: "forwards to the reviews and window-table modules of src/server/store/"
  },
  {
    path: "src/service/catalog_reader.js",
    owner: "TypeScript SV6",
    why: "forwards to src/server/library/reader.ts"
  },
  {
    path: "src/service/request_door.js",
    owner: "TypeScript SV7",
    why: "forwards to src/server/http/request-door.ts for the helper"
  },
  {
    path: "src/service/index.js",
    owner: "TypeScript SV7",
    why: "forwards to src/server/main.ts for the commands, the scripts and the tests"
  }
];

var BUNDLE_OUTPUT = "dist/lahe-layer.js";
var LIBRARY_OUTPUT = "dist/lahe-library.js";
var GLOBAL_NAMESPACE = "LAHE";

function allFiles() {
  return LAYER_FILES.concat(NON_BUNDLE_FILES, CATALOG_PAGE, FORWARDERS);
}

function entryFor(path) {
  var all = allFiles();
  for (var i = 0; i < all.length; i += 1) {
    if (all[i].path === path) return all[i];
  }
  return null;
}

function ownerOf(path) {
  var entry = entryFor(path);
  return entry ? entry.owner : null;
}

// The entries the build script bundles: everything in the bundle that
// actually exists yet.
function builtFiles() {
  return LAYER_FILES.filter(function (entry) {
    return entry.planned !== true;
  });
}

// Paths a later task still has to create. The gate reports them so "nobody
// built it" is visible rather than discovered at a checkpoint.
function plannedFiles() {
  return allFiles().filter(function (entry) {
    return entry.planned === true;
  });
}

// The entries the build script bundles into the Library page's file:
// CATALOG_PAGE without the planned entries, as builtFiles() does.
function libraryFiles() {
  return CATALOG_PAGE.filter(function (entry) {
    return entry.planned !== true;
  });
}

// Paths on the Phase 4B cleanup batch. Nothing is deleted during the build.
function cutFiles() {
  return allFiles().filter(function (entry) {
    return entry.cut === true;
  });
}

module.exports = {
  LAYER_FILES: LAYER_FILES,
  NON_BUNDLE_FILES: NON_BUNDLE_FILES,
  CATALOG_PAGE: CATALOG_PAGE,
  FORWARDERS: FORWARDERS,
  BUNDLE_OUTPUT: BUNDLE_OUTPUT,
  LIBRARY_OUTPUT: LIBRARY_OUTPUT,
  GLOBAL_NAMESPACE: GLOBAL_NAMESPACE,
  allFiles: allFiles,
  entryFor: entryFor,
  ownerOf: ownerOf,
  builtFiles: builtFiles,
  libraryFiles: libraryFiles,
  plannedFiles: plannedFiles,
  cutFiles: cutFiles
};
