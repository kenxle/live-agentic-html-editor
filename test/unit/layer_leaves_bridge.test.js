// read-when: Changing a forwarder or bundle entry of the listeners, selection, blocks, anchor, pointing, protect, replay, highlight, conflict toast, rail, zoom, Active tab, edit rows, choices, comments, export, store, edit rules or style switch modules, or when one of these tests fails.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const build = require("../../scripts/build-layer.js");
const manifest = require("../../src/shared/manifest.js");

const REPO_ROOT = path.join(__dirname, "..", "..");

const EXPORTS = {
  tabActive: ["createActiveTab"],
  tabEdits: ["createEditsTab"],
  anchor: [
    "NEAR_MAX", "NOT_UNIQUE", "PROBE", "SKIP_TAGS", "STAMP_REASON", "authorNameOf", "descriptorFor", "eachElement",
    "elementReadingOf", "findByStamp", "fingerprintOf", "foundContextFor", "headingOf", "isContainerOfBlocks",
    "isDrawing", "isSkipped", "mint", "pageReadingOf", "pathOf", "readReference", "resolve", "scopeFor", "scopeOf",
    "signatureOf", "subjectFor", "withPageReading", "wordsOf"
  ],
  pointing: ["bestGuess"],
  inject: ["CLEARED_GROUPS", "install"],
  protect: [
    "BEFORE_MORPH_EVENTS", "FRAMEWORKS", "LAYER", "MINTED_REGION_ATTRIBUTE", "MORPH_EVENTS", "PROTECTED_ATTRIBUTE",
    "SKIP_ATTRIBUTES", "counters", "displacedChange", "findRegion", "install", "isProtected", "mark", "noteCaret",
    "onRelease", "openEditTest", "protectedBlocks", "protectedElement", "protectedItemId", "rebindTo", "regionKeyFor",
    "release", "repairOpenEdit", "resetCounters", "snapshot", "snapshotAfterTyping", "touches", "uninstall", "useLayers",
    "veto"
  ],
  replay: [
    "BRANCH", "CONFLICT_TITLE", "CHECK_REOPEN_COOLDOWN_MS", "EARLIER_REVISION_MESSAGE", "KEEP_MINE_PARTIAL_MESSAGE", "PAGE_CHECK_REASON",
    "QUIET_MAX_WAIT_MS", "QUIET_MS", "REASON", "SETTLE_AFTER_CHANGE_MS", "SETTLE_MAX_MS", "SETTLE_MS", "STAMP_LOST_NOTE",
    "applyItem", "applyRecord", "beginReading", "bindElement", "boundIds", "cancelQuietPass", "clearConflict", "compare", "configure",
    "conflictFor", "conflictIds", "context", "counters", "createMutationGate", "createSettling", "dropConflict",
    "elementOf", "endDisplaced", "flagConflict", "followingTexts", "formattingLost", "isInertBatch", "isSettling", "lastPass",
    "letGoOfConflicts", "locate", "markupSaysAfter", "missingEmphasis", "noteMutations", "noteSettling", "onSettled",
    "pageCheckIds", "pageCheckOptions", "pageCheckReasonFor", "pageTextOf", "paintChoices", "quietPassPending", "replaying",
    "resetCounters", "resolveConflict", "resultOf", "runPass", "schedule", "splitRegion", "splitWritePlan", "whenChosen"
  ],
  highlight: [
    "CHANGED_MS", "NAME", "RAIL_ALLOWANCE_PROP", "SCHEME_ATTR", "SEND_TIP_CSS", "SURFACE_ID", "createHighlights",
    "createPassingMarks", "fenceTypingKeys", "isLocked", "isTypingKey", "paintSendButton", "paintSendButtons",
    "paintSendForField", "refusesWholeElement", "refusesWholePaint", "setLocked", "setSendTip", "shared"
  ],
  listeners: ["GROUP", "count", "createRegistry", "on", "shared"],
  selection: [
    "BLOCK_TAGS", "blockFor", "caretContainer", "caretNode", "containsCaret", "currentRange", "hasSelection",
    "placeCaretAtStart", "selectedRange"
  ],
  blocks: [
    "CONTAINER_TAGS", "canHoldRun", "hostFor", "insertPointAfter", "isContainerAnchor", "leafWalk", "leavesAbove", "leavesAfter", "runClashFor",
    "runElementsFor", "startPointIn", "swapTag", "writeBlock"
  ],
  conflictToast: ["SEEN_PREFIX", "bodyFor", "createConflictToasts", "titleFor"],
  comments: [
    "POPOVER_DELAY_MS", "POPOVER_KEYS", "createComments", "createPillOffer", "createSelectionPill", "elementForPick",
    "headingTextFor", "offeredSelection", "placeOfElement", "spotFor", "targetOfElement", "targetOfSelection"
  ],
  editRules: [
    "CEILING_WARN_RATIO", "DRAFT_DEFER_BYTES", "DRAFT_IDLE_MS", "DRAFT_MAX_WAIT_MS", "EDITABLE_ATTRS",
    "RUN_BLOCK_OVERHEAD", "RUN_BYTES_FACTOR", "SESSION_HISTORY_MAX", "SESSION_HISTORY_MAX_CHARS",
    "TYPING_BURST_IDLE_MS", "addParagraphAfter", "allowedTypes", "anchorBlockFor",
    "caretIn", "caretTo", "caretToEnd", "committedEdit", "compareVersions", "createDraftClock", "createEditRecords",
    "createEditSession", "createOpenBlocks", "createRecordFinder", "createSittingReader", "createSizeLimit",
    "createStepHistory", "createTakeBack", "decideInput", "deleteAdded", "deleteItem", "deleteSpan", "deletedBlock",
    "draftEdit", "ensureLine", "enterFor", "escaped", "foldWords", "growsEdit", "hasWords", "isAtEnd", "isAtStart",
    "isInputMethodKey", "isNestedShape", "isOnlyMovedWords", "isSameSitting", "letsGoOfBlock", "liveRange",
    "makeEditable", "mergeUnits", "movedOffAnchor", "movedOnSplit", "openedEdit", "originOf",
    "placeCaretIn", "placeSplit", "plainPieces", "prepareCommands", "recoveredEdit", "selectFrom", "shapeOf",
    "sittingIn", "storedBlock", "tailTagFor", "takeOutEmpty", "textsIn", "typeStateAt", "unitsOf", "verdictOf",
    "versionOf", "versionOfMarkup", "wasCommitted", "writeBreakIn", "writeEnter", "writeFormat", "writeStep",
    "writeText", "writeType", "writtenBlock"
  ],
  editView: [
    "BAR_CLASS", "BAR_GAP", "BAR_ROOM", "CEILING_FULL", "CEILING_WARN", "DELETE_BLOCK_LABEL", "DELETE_ITEM_LABEL",
    "EDIT_STYLE", "FRAME_CLASS", "FRAME_PAD", "HINT_EDIT_STATE", "HINT_FINISH", "INSERT_LINE_LABEL", "LABEL_EDITING",
    "LINE_HALF", "LINE_SLACK", "PLACEHOLDER", "SENT", "TEXTS_LOOKED_AT", "UNDO_ALREADY_TAKEN_BACK", "WRITING_AT_START",
    "barSpotFor", "caretLine", "createEditBar", "createEditFrame", "createPageRoom", "createTypeMenu",
    "createWriteHereLine", "createWritingAids", "gapAt", "railRoom", "roomWanted", "scrollToReveal", "textBottomAbove",
    "textTopBelow", "writingAfter"
  ],
  overlay: [
    "CARD_ASKING_ATTR", "CARD_COLLAPSED_ATTR", "CARD_LATE_ATTR", "CARD_UNREAD_ATTR", "CARD_UNSEEN_ATTR",
    "CHEVRON_ICON", "COLLAPSED_LINE_MAX", "END_REVIEW", "EXIT_ICON", "EXIT_ICON_PATH", "FILTER", "FILTER_ICON",
    "HAND_EDIT_ATTR", "LIMIT_SEPARATE_STORAGE_NO_HELPER", "MARK_DONE", "PDF", "PDF_ICON", "PDF_ICON_PATH",
    "PILL_TITLE", "PRESENT", "RAIL_DEFAULT_CSS_WIDTH", "RAIL_EDGE_GAP", "RAIL_MIN_WIDTH", "SEARCH_MISS_ATTR",
    "SEND_TIP_CSS", "STATUS", "STATUS_SHORT", "STATUS_TEXT", "STYLE_ICON", "STYLE_ICON_PATH", "TAB", "TABS",
    "TOAST_FLING_MIN_PX", "TOAST_FLING_SPEED", "TOAST_GONE", "TOAST_MAX", "TOAST_SWIPE_MAX_PX", "TOAST_SWIPE_SLOP",
    "activityAt", "ageLabel", "agentLine", "agesByItself", "bannerView", "captionTimeLabel", "choiceAnswerText",
    "clampRailWidth", "clipAtWord", "collapsedLineText", "createPaneSearch", "createRail", "createSwipe",
    "defaultRailWidth", "emptyPageLines", "endReviewCounts", "fillTurn", "fullTime", "isLocked", "isQuietDraft",
    "isTabName", "isTypingKey", "isUnchangedDraft", "paintSendButton", "paintSendButtons", "paintSendForField",
    "paneForItem", "placeIn", "runSummary", "sampleSwipeVelocity", "searchEmptyText", "searchMatches", "setLocked",
    "setSendTip", "setTurnTime", "shared", "shouldDismissSwipe", "standingMessage", "standsBefore", "statusView",
    "timestampLabel", "toastSwipeThreshold", "unfinishedSentence"
  ],
  tabDone: ["createDoneTab"],
  bootRules: [
    "DRAWN_AT_ONCE", "FRAMED_REASON", "INTERACTION_BUSY_MS", "LONGEST_SLICE_MS", "PUT_BACK_AT_ONCE", "PUT_BACK_WAIT_MS", "SKIPPED_FRAMED", "SLICE_MS", "asksForOldRecords", "bindRailChords", "bringOldRecords", "chordAct", "clearOthers",
    "createAccess", "createAfterSave", "createCardsByName", "createCheckOnce", "createLoading", "createPageStore", "createReaderActivity", "createRecordBook",
    "createStyleDesk", "createSurfaceKeeper", "createThisPage", "drawQueued", "endReview", "frameDecision", "isFramed", "markWhatChanged", "mayComment", "mayEdit",
    "pageBreath", "postOptions", "putRailBack", "putReaderBack", "queue", "readScriptConfig", "repaintOpen", "resolveConfig", "showOnPage", "takeReviewHere"
  ],
  choices: ["REFUSAL", "chipDetail", "createChoices", "judge"],
  store: ["createStore", "shared"],
  zoom: [
    "BUTTON_SIZE", "KEY_ZOOM", "MARGIN", "MAX_SCALE", "MIN_SCALE", "PAN_STEP", "buttonSpot", "createZoom", "fitView",
    "imgQualifies", "percentLabel", "svgQualifies", "wheelFactor", "zoomAbout"
  ],
  styleSwitch: ["HOUSE_ID", "HOUSE_NAME", "WORDS", "createStyleSwitch", "isHexColour", "isWaiting", "noteWords", "panelView"],
  exporter: [
    "SCOPE", "SLICE_LABEL", "configure", "createExport", "exportRecords", "filenameFor", "recordsFromBody",
    "renderReviewText", "unionById"
  ]
};

const FORWARDED = {
  tabActive: "tab_active",
  tabEdits: "tab_edits",
  tabDone: "tab_done",
  anchor: "anchor",
  pointing: "pointing",
  protect: "protect",
  replay: "replay",
  highlight: "highlight",
  listeners: "listeners",
  selection: "selection",
  blocks: "blocks",
  conflictToast: "conflict_toast",
  overlay: "overlay",
  store: "store",
  styleSwitch: "style_switch",
  zoom: "zoom",
  exporter: "export",
  comments: "comments",
  inject: "inject"
};

test.after(() => build.stop());

test("each old path is a plain writable object with exactly the new modules' names", () => {
  for (const [name, file] of Object.entries(FORWARDED)) {
    const old = require("../../src/layer/" + file + ".js");
    assert.deepEqual(Object.keys(old).sort(), [...EXPORTS[name]].sort(), name);
    const first = EXPORTS[name][0];
    const kept = old[first];
    old[first] = "replaced";
    assert.equal(old[first], "replaced", name);
    old[first] = kept;
  }
});

test("in a page each name holds the same exports, and export and exporter are one object", async () => {
  const entries = manifest.LAYER_FILES.filter((entry) => (entry.registers || []).some((name) => Object.hasOwn(EXPORTS, name)));
  const code = await build.bundle({ root: REPO_ROOT, entries, title: "b1 bridges", namespace: true });
  const page = { document: {}, crypto: globalThis.crypto };
  page.window = page;
  vm.createContext(page);
  vm.runInContext(code, page);
  for (const [name, names] of Object.entries(EXPORTS)) {
    assert.deepEqual(Object.keys(page.LAHE[name]).sort(), [...names].sort(), name);
  }
  assert.equal(page.LAHE.export, page.LAHE.exporter);
});

test("every name an old layer file asks the namespace for is there in a page", async () => {
  const code = await build.bundle({ root: REPO_ROOT, entries: manifest.LAYER_FILES, title: "the whole layer", namespace: true });
  const page = { document: { readyState: "loading", addEventListener() {}, querySelector: () => null }, crypto: globalThis.crypto };
  page.window = page;
  vm.createContext(page);
  vm.runInContext(code, page);
  const missing = [];
  for (const file of manifest.LAYER_FILES.map((entry) => entry.path).filter((name) => /^src\/layer\/.*\.js$/.test(name))) {
    const text = fs.readFileSync(path.join(REPO_ROOT, file), "utf8");
    for (const [asked, name, member] of text.matchAll(/\b(?:ns|LAHE)\.(\w+)(?:\.(\w+))?/g)) {
      const found = page.LAHE[name];
      if (found === undefined || (member !== undefined && !(member in found))) missing.push(file + ": " + asked);
    }
  }
  assert.deepEqual(missing, []);
});
