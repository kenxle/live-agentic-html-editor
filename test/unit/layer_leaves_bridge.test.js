// read-when: Changing a forwarder or bundle entry of the listeners, selection, blocks, anchor, pointing, protect, replay, highlight, conflict toast, rail, zoom, choices, comments, export, store, edit rules or style switch modules, or when one of these tests fails.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const vm = require("node:vm");

const build = require("../../scripts/build-layer.js");
const manifest = require("../../src/shared/manifest.js");

const REPO_ROOT = path.join(__dirname, "..", "..");

const EXPORTS = {
  anchor: [
    "NEAR_MAX", "NOT_UNIQUE", "PROBE", "SKIP_TAGS", "STAMP_REASON", "authorNameOf", "descriptorFor", "eachElement",
    "elementReadingOf", "findByStamp", "fingerprintOf", "foundContextFor", "headingOf", "isContainerOfBlocks",
    "isDrawing", "isSkipped", "mint", "pageReadingOf", "pathOf", "readReference", "resolve", "scopeFor", "scopeOf",
    "signatureOf", "subjectFor", "withPageReading", "wordsOf"
  ],
  pointing: ["bestGuess"],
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
    "applyItem", "applyRecord", "bindElement", "boundIds", "cancelQuietPass", "clearConflict", "compare", "configure",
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
    "CONTAINER_TAGS", "canHoldRun", "hostFor", "insertPointAfter", "isContainerAnchor", "leafWalk", "leavesAfter", "runClashFor",
    "runElementsFor", "startPointIn", "swapTag", "writeBlock"
  ],
  conflictToast: ["SEEN_PREFIX", "bodyFor", "createConflictToasts", "titleFor"],
  comments: [
    "POPOVER_DELAY_MS", "POPOVER_KEYS", "createComments", "createPillOffer", "createSelectionPill", "elementForPick",
    "headingTextFor", "offeredSelection", "placeOfElement", "spotFor", "targetOfElement", "targetOfSelection"
  ],
  editRules: [
    "CEILING_WARN_RATIO", "DRAFT_DEFER_BYTES", "DRAFT_IDLE_MS", "DRAFT_MAX_WAIT_MS", "RUN_BLOCK_OVERHEAD", "RUN_BYTES_FACTOR",
    "UNDO_ALREADY_TAKEN_BACK", "committedEdit", "compareVersions", "createDraftClock", "createEditRecords", "createEditSession",
    "createRecordFinder", "createSizeLimit", "createTakeBack", "deletedBlock", "draftEdit", "foldWords", "isNestedShape",
    "isOnlyMovedWords", "isSameSitting", "letsGoOfBlock", "movedOffAnchor", "movedOnSplit", "openedEdit", "originOf",
    "recoveredEdit", "shapeOf", "sittingIn", "storedBlock", "verdictOf", "versionOfMarkup", "wasCommitted"
  ],
  railParts: [
    "CARD_ASKING_ATTR", "CARD_COLLAPSED_ATTR", "CARD_LATE_ATTR", "CARD_UNREAD_ATTR", "CARD_UNSEEN_ATTR",
    "CHEVRON_ICON", "COLLAPSED_LINE_MAX", "DOT_WORDS", "END_REVIEW", "EXIT_ICON", "EXIT_ICON_PATH", "FILTER",
    "FILTER_EMPTY", "FILTER_ICON", "FILTER_LABEL", "FOLD_ALL", "HAND_EDIT_ATTR", "HELPER_RESTART_MESSAGE",
    "LIMIT_SEPARATE_STORAGE_NO_HELPER", "MARK_DONE", "PDF", "PDF_ICON", "PDF_ICON_PATH", "PILL_TITLE", "PRESENT",
    "RAIL_CSS", "RAIL_DEFAULT_CSS_WIDTH", "RAIL_EDGE_GAP", "RAIL_GRIP_LABEL", "RAIL_KEY_STEP", "RAIL_MAX_FRACTION",
    "RAIL_MAX_MARGIN", "RAIL_MIN_WIDTH", "RAIL_TOKENS", "RAIL_TOKENS_DARK", "SEARCH_MISS_ATTR",
    "SEARCH_PLACEHOLDER", "STATUS", "STATUS_SHORT", "STATUS_TEXT", "STYLE_ICON", "STYLE_ICON_PATH",
    "SWIPE_VELOCITY_WINDOW_MS", "TAB", "TABS", "TOAST_FLING_MIN_PX", "TOAST_FLING_SPEED", "TOAST_GONE", "TOAST_MAX",
    "TOAST_MS", "TOAST_OUT_MS", "TOAST_SWIPE_FRACTION", "TOAST_SWIPE_MAX_PX", "TOAST_SWIPE_SLOP", "activityAt",
    "ageLabel", "agentLine", "bannerView", "boxOf", "captionTimeLabel", "cardWait", "chipLines", "choiceAnswerText",
    "clampRailWidth", "clipAtWord", "collapsedLineText", "copyText", "createChipRows", "createDetails",
    "createDoublePress", "createEndPanel", "createFailureList", "createHeadMenu", "createPaneHead",
    "createPaneSearch", "createPdfTray", "createPill", "createPopovers", "createRailGrip", "createRefusalPanel",
    "createShortcutsPanel", "createStyleDropdown", "createSwipe", "createToastColumn", "createToastStack",
    "defaultRailWidth", "emptyPageLines", "endReviewCounts", "fillTurn", "fullTime", "isBlankStartDraft",
    "isQuietDraft", "isTabName", "isUnchangedDraft", "maker", "morph", "paneForItem", "placeIn", "readAgentAnswer",
    "runSummary", "sampleSwipeVelocity", "searchEmptyText", "searchMatches", "setAttribute", "setHidden", "setText",
    "setTurnTime", "shellOf", "shouldDismissSwipe", "spotFromRect", "standsBefore", "statusView", "timestampLabel",
    "toastSwipeThreshold", "unfinishedSentence", "waitsOnAgent"
  ],
  doneWords: [
    "NEGLECT_MS", "PROOFREAD", "aboutLine", "agentName", "agentText", "agentTurn", "answeredProofread", "clip",
    "createContinuing", "createReadMarks", "createRecordKeeper", "createRecordMemory", "createReplyToasts",
    "createVisits", "earlierWords", "foldReply", "foldedRoundCount", "followUpNotice", "forgetPageLife",
    "keepMineRecord", "lifeOf", "marksAfter", "noticeOf", "proofreadOffer", "readPolledEvent", "reviewerWords",
    "roundStartsExpanded", "sameRecord", "staleNotice", "threadView", "toastLabel", "toastText", "unreadByTab",
    "waitingSentence"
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
  anchor: "anchor",
  pointing: "pointing",
  protect: "protect",
  replay: "replay",
  highlight: "highlight",
  listeners: "listeners",
  selection: "selection",
  blocks: "blocks",
  conflictToast: "conflict_toast",
  railParts: "rail_parts",
  store: "store",
  styleSwitch: "style_switch",
  zoom: "zoom",
  exporter: "export",
  comments: "comments"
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

test("the Done tab carries only its maker: the unread rule is the domain's, for the rail and the helper alike", () => {
  assert.deepEqual(Object.keys(require("../../src/layer/tab_done.js")), ["createDoneTab"]);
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
