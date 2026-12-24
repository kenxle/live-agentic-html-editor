/*
 * read-when: A browser spec needs a name on window.LAHE that the shipped file does not have.
 */

import "../../../src/browser/review-layer/main.ts";
import { booted } from "../../../src/browser/review-layer/boot/boot.ts";
import { isPublished } from "../../../src/browser/review-layer/boot/public-handle.ts";
import * as anchor from "../../../src/browser/review-layer/anchoring/anchor.ts";
import * as blockBuild from "../../../src/browser/review-layer/anchoring/block-build.ts";
import * as blocks from "../../../src/browser/review-layer/anchoring/blocks.ts";
import * as describe from "../../../src/browser/review-layer/anchoring/describe.ts";
import * as elementReaders from "../../../src/browser/review-layer/anchoring/element-readers.ts";
import * as mintReference from "../../../src/browser/review-layer/anchoring/mint-reference.ts";
import * as pageTree from "../../../src/browser/review-layer/anchoring/page-tree.ts";
import * as pointing from "../../../src/browser/review-layer/anchoring/pointing.ts";
import * as readingSession from "../../../src/browser/review-layer/anchoring/reading-session.ts";
import * as reference from "../../../src/browser/review-layer/anchoring/reference.ts";
import * as selection from "../../../src/browser/review-layer/anchoring/selection.ts";
import type { Editing, EditingOptions } from "../../../src/browser/review-layer/editing/editing-types.ts";
import * as editing from "../../../src/browser/review-layer/editing/editing.ts";
import * as highlightNames from "../../../src/browser/review-layer/protection/highlight-names.ts";
import * as highlight from "../../../src/browser/review-layer/protection/highlight.ts";
import * as morphFrameworks from "../../../src/browser/review-layer/protection/morph-frameworks.ts";
import * as pageGuard from "../../../src/browser/review-layer/protection/page-guard.ts";
import * as passingMarks from "../../../src/browser/review-layer/protection/passing-marks.ts";
import * as protect from "../../../src/browser/review-layer/protection/protect.ts";
import * as regionKey from "../../../src/browser/review-layer/protection/region-key.ts";
import * as surfaceNames from "../../../src/browser/review-layer/protection/surface-names.ts";
import * as typingFence from "../../../src/browser/review-layer/protection/typing-fence.ts";
import * as wholePaint from "../../../src/browser/review-layer/protection/whole-paint.ts";
import * as cardPlace from "../../../src/browser/review-layer/rail/card-place.ts";
import * as cardWords from "../../../src/browser/review-layer/rail/card-words.ts";
import * as choiceAnswer from "../../../src/browser/review-layer/rail/choice-answer.ts";
import * as endReviewWords from "../../../src/browser/review-layer/rail/end-review-words.ts";
import * as headWords from "../../../src/browser/review-layer/rail/head-words.ts";
import * as icons from "../../../src/browser/review-layer/rail/icons.ts";
import * as lockedControls from "../../../src/browser/review-layer/rail/locked-controls.ts";
import * as paneSearch from "../../../src/browser/review-layer/rail/pane-search.ts";
import * as railNames from "../../../src/browser/review-layer/rail/rail-names.ts";
import * as railWidth from "../../../src/browser/review-layer/rail/rail-width.ts";
import * as rail from "../../../src/browser/review-layer/rail/rail.ts";
import * as runSummary from "../../../src/browser/review-layer/rail/run-summary.ts";
import * as sendButton from "../../../src/browser/review-layer/rail/send-button.ts";
import * as statusWords from "../../../src/browser/review-layer/rail/status-words.ts";
import * as active from "../../../src/browser/review-layer/rail/tabs/active.ts";
import * as edits from "../../../src/browser/review-layer/rail/tabs/edits.ts";
import * as timeWords from "../../../src/browser/review-layer/rail/time-words.ts";
import * as toastSwipe from "../../../src/browser/review-layer/rail/toast-swipe.ts";
import * as turn from "../../../src/browser/review-layer/rail/turn.ts";
import * as zoomRules from "../../../src/browser/review-layer/rail/zoom-rules.ts";
import * as zoom from "../../../src/browser/review-layer/rail/zoom.ts";
import * as applyRecord from "../../../src/browser/review-layer/review/apply-record.ts";
import * as commentTarget from "../../../src/browser/review-layer/review/comment-target.ts";
import { createComments } from "../../../src/browser/review-layer/review/comments.ts";
import type { Comments, CommentsOptions } from "../../../src/browser/review-layer/review/comments.ts";
import * as conflictAnswer from "../../../src/browser/review-layer/review/conflict-answer.ts";
import * as conflicts from "../../../src/browser/review-layer/review/conflicts.ts";
import * as mutationGate from "../../../src/browser/review-layer/review/mutation-gate.ts";
import * as pageCheck from "../../../src/browser/review-layer/review/page-check.ts";
import * as pillOffer from "../../../src/browser/review-layer/review/pill-offer.ts";
import * as recordCompare from "../../../src/browser/review-layer/review/record-compare.ts";
import * as blockScan from "../../../src/browser/review-layer/review/reload/block-scan.ts";
import * as changedBlocks from "../../../src/browser/review-layer/review/reload/changed-blocks.ts";
import * as owedScan from "../../../src/browser/review-layer/review/reload/owed-scan.ts";
import * as pageReloader from "../../../src/browser/review-layer/review/reload/page-reloader.ts";
import * as pageVersion from "../../../src/browser/review-layer/review/reload/page-version.ts";
import * as railMarker from "../../../src/browser/review-layer/review/reload/rail-marker.ts";
import * as readingPlace from "../../../src/browser/review-layer/review/reload/reading-place.ts";
import * as steadyPage from "../../../src/browser/review-layer/review/reload/steady-page.ts";
import * as tabMemory from "../../../src/browser/review-layer/review/reload/tab-memory.ts";
import * as replayContext from "../../../src/browser/review-layer/review/replay-context.ts";
import * as replay from "../../../src/browser/review-layer/review/replay.ts";
import * as selectionPill from "../../../src/browser/review-layer/review/selection-pill.ts";
import * as settling from "../../../src/browser/review-layer/review/settling.ts";
import * as splitRegion from "../../../src/browser/review-layer/review/split-region.ts";
import * as attention from "../../../src/browser/review-layer/review/sync/attention.ts";
import * as claimAnswer from "../../../src/browser/review-layer/review/sync/claim-answer.ts";
import * as connectionJudge from "../../../src/browser/review-layer/review/sync/connection-judge.ts";
import * as connectionWords from "../../../src/browser/review-layer/review/sync/connection-words.ts";
import * as connection from "../../../src/browser/review-layer/review/sync/connection.ts";
import * as heldRecords from "../../../src/browser/review-layer/review/sync/held-records.ts";
import * as itemEvents from "../../../src/browser/review-layer/review/sync/item-events.ts";
import * as pageLeaving from "../../../src/browser/review-layer/review/sync/page-leaving.ts";
import * as postPlan from "../../../src/browser/review-layer/review/sync/post-plan.ts";
import * as poster from "../../../src/browser/review-layer/review/sync/poster.ts";
import * as refusals from "../../../src/browser/review-layer/review/sync/refusals.ts";
import * as replyPoll from "../../../src/browser/review-layer/review/sync/reply-poll.ts";
import * as requests from "../../../src/browser/review-layer/review/sync/requests.ts";
import * as storageStatus from "../../../src/browser/review-layer/review/sync/storage-status.ts";
import * as sync from "../../../src/browser/review-layer/review/sync/sync.ts";
import * as windowHold from "../../../src/browser/review-layer/review/sync/window-hold.ts";
import { memoryStorage } from "../../../src/browser/review-layer/storage/browser-storage.ts";
import * as store from "../../../src/browser/review-layer/storage/store.ts";
import * as agentCommands from "../../../src/contract/agent-commands.ts";
import * as agentLiveness from "../../../src/contract/agent-liveness.ts";
import * as choice from "../../../src/contract/choice.ts";
import * as errorBody from "../../../src/contract/error-body.ts";
import * as events from "../../../src/contract/events.ts";
import * as failureCodes from "../../../src/contract/failure-codes.ts";
import * as failureRow from "../../../src/contract/failure-row.ts";
import * as failureTable from "../../../src/contract/failure-table.ts";
import * as failures from "../../../src/contract/failures.ts";
import * as fieldClass from "../../../src/contract/field-class.ts";
import * as flush from "../../../src/contract/flush.ts";
import * as headers from "../../../src/contract/headers.ts";
import * as helperAddress from "../../../src/contract/server-address.ts";
import * as itemCheck from "../../../src/contract/item-check.ts";
import * as jsonObject from "../../../src/contract/json-object.ts";
import * as library from "../../../src/contract/library.ts";
import * as markers from "../../../src/contract/markers.ts";
import * as record from "../../../src/contract/record.ts";
import * as replies from "../../../src/contract/replies.ts";
import * as requestChecks from "../../../src/contract/request-checks.ts";
import * as reviewWrite from "../../../src/contract/review-write.ts";
import * as routes from "../../../src/contract/routes.ts";
import * as runLimits from "../../../src/contract/run-limits.ts";
import * as safeId from "../../../src/contract/safe-id.ts";
import * as scriptTag from "../../../src/contract/script-tag.ts";
import * as serviceContract from "../../../src/contract/service-contract.ts";
import * as siteAddresses from "../../../src/contract/site-addresses.ts";
import * as acceptedPageTexts from "../../../src/domain/accepted-page-texts.ts";
import * as blockText from "../../../src/domain/block-text.ts";
import * as changeText from "../../../src/domain/change-text.ts";
import * as choiceState from "../../../src/domain/choice-state.ts";
import * as cleanMarkup from "../../../src/domain/clean-markup.ts";
import * as comparison from "../../../src/domain/comparison.ts";
import * as embeddedValue from "../../../src/domain/embedded-value.ts";
import * as formatting from "../../../src/domain/formatting.ts";
import * as gestureHints from "../../../src/domain/gesture-hints.ts";
import * as gestures from "../../../src/domain/gestures.ts";
import * as htmlSyntax from "../../../src/domain/html-syntax.ts";
import * as historyKeys from "../../../src/domain/history-keys.ts";
import * as itemRevisions from "../../../src/domain/item-revisions.ts";
import * as itemStatus from "../../../src/domain/item-status.ts";
import * as mint from "../../../src/domain/mint.ts";
import * as pageCheckModule from "../../../src/domain/page-check.ts";
import * as pageIdentity from "../../../src/domain/page-identity.ts";
import * as proofread from "../../../src/domain/proofread.ts";
import * as replyUnread from "../../../src/domain/reply-unread.ts";
import * as revert from "../../../src/domain/revert.ts";
import * as reviewBounds from "../../../src/domain/review-bounds.ts";
import * as reviewJson from "../../../src/domain/review-json.ts";
import * as reviewPages from "../../../src/domain/review-pages.ts";
import * as reviewShape from "../../../src/domain/review-shape.ts";
import * as reviewText from "../../../src/domain/review-text.ts";
import * as runBlocks from "../../../src/domain/run-blocks.ts";
import * as runCheck from "../../../src/domain/run-check.ts";
import * as runMatch from "../../../src/domain/run-match.ts";
import * as runRecord from "../../../src/domain/run-record.ts";
import * as sendKey from "../../../src/domain/send-key.ts";
import * as stampSource from "../../../src/domain/stamp-source.ts";
import * as subject from "../../../src/domain/subject.ts";
import * as text from "../../../src/domain/text.ts";
import * as thread from "../../../src/domain/thread.ts";
import * as toolRound from "../../../src/domain/tool-round.ts";

const shared = store.createStore({ sessionBacking: memoryStorage() });

const comments = {
  ...commentTarget,
  ...selectionPill,
  ...pillOffer,
  createComments: (options: Omit<CommentsOptions, "store"> & Partial<Pick<CommentsOptions, "store">>): Comments =>
    createComments({ store: shared, ...options })
};

const STATELESS = {
  anchor: { ...anchor, ...mintReference, ...describe, ...elementReaders, ...pageTree, ...readingSession, ...reference },
  normalize: {
    ...text, ...htmlSyntax, ...formatting, ...cleanMarkup, ...embeddedValue, ...blockText, ...comparison,
    ...runBlocks, ...runMatch
  },
  record: {
    ...record, ...fieldClass, ...runLimits, ...choice, ...itemCheck, ...mint, ...pageIdentity, ...stampSource,
    ...itemRevisions, ...itemStatus, ...toolRound, ...thread, ...pageCheckModule, ...replyUnread,
    ...acceptedPageTexts, ...subject, ...changeText, ...revert, ...runRecord, ...runCheck, ...proofread,
    ...choiceState
  },
  sync: { ...blockScan },
  protocol: {
    ...agentCommands, ...agentLiveness, ...errorBody, ...events, ...flush, ...headers, ...helperAddress, ...jsonObject,
    ...library, ...replies, ...requestChecks, ...reviewWrite, ...routes, ...safeId, ...scriptTag,
    ...serviceContract, ...siteAddresses
  },
  tabEdits: { ...edits }
};

const ALL = {
  ...STATELESS,
  blocks: { ...blocks, ...blockBuild },
  comments,
  editing: {
    ...editing,
    createEditing: (options: Omit<EditingOptions, "store"> & Partial<Pick<EditingOptions, "store">>): Editing =>
      editing.createEditing({ store: shared, ...options })
  },
  failures: { ...failureCodes, ...failureRow, ...failureTable, ...failures },
  gestures: { ...gestures, ...sendKey, ...gestureHints, ...historyKeys },
  highlight: {
    ...highlight, ...highlightNames, ...surfaceNames, ...wholePaint, ...passingMarks, ...typingFence,
    ...sendButton, ...lockedControls
  },
  markers: { ...markers },
  overlay: {
    ...rail, ...railNames, ...statusWords, ...cardWords, ...runSummary, ...choiceAnswer, ...timeWords,
    ...cardPlace, ...turn, ...headWords, ...icons, ...endReviewWords, ...railWidth, ...toastSwipe,
    ...paneSearch, ...sendButton, ...lockedControls
  },
  pointing: { ...pointing },
  protect: { ...protect, ...pageGuard, ...morphFrameworks, ...regionKey },
  replay: {
    ...replay, ...replayContext, ...settling, ...mutationGate, ...recordCompare, ...splitRegion, ...conflicts,
    ...conflictAnswer, ...applyRecord, ...pageCheck
  },
  review_format: { ...reviewShape, ...reviewJson, ...reviewText, ...reviewBounds, ...reviewPages },
  selection: { ...selection },
  store: { ...store, shared },
  sync: {
    ...sync, ...attention, ...requests, ...itemEvents, ...refusals, ...claimAnswer, ...connectionWords,
    ...postPlan, ...poster, ...connectionJudge, ...connection, ...storageStatus, ...replyPoll, ...heldRecords,
    ...windowHold, ...pageLeaving, ...tabMemory, ...blockScan, ...changedBlocks, ...readingPlace,
    ...steadyPage, ...railMarker, ...pageVersion, ...pageReloader, ...owedScan
  },
  tabActive: { ...active },
  zoom: { ...zoom, ...zoomRules }
};

const names: unknown = Reflect.get(window, "LAHE");
const isBesideAnother = isPublished(window) && booted() === null;
if (typeof names === "object" && names !== null) Object.assign(names, isBesideAnother ? STATELESS : ALL);
