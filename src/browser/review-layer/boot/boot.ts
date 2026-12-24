/*
 * read-when: Changing the order in which Lahe is built, joined, started or taken down.
 */

import { tolerateStorageQuota } from "../../../contract/failures.ts";
import type { Failure } from "../../../contract/failures.ts";
import { isInsideOverlay } from "../../../contract/markers.ts";
import { SCRIPT_ATTR } from "../../../contract/script-tag.ts";
import { createEditing } from "../editing/editing.ts";
import { GROUP, shared as listeners } from "../listeners.ts";
import { shared as highlights } from "../protection/highlight.ts";
import { install as guardPage, uninstall as uninstallGuard } from "../protection/page-guard.ts";
import { createCardsByName } from "../rail/cards-by-name.ts";
import { createConflictToasts } from "../rail/conflict-toast.ts";
import { bindRailChords } from "../rail/rail-chords.ts";
import type { StorageStatus } from "../rail/rail-names.ts";
import { createRail } from "../rail/rail.ts";
import { createStyleDesk } from "../rail/style-desk.ts";
import type { StyleDesk } from "../rail/style-desk.ts";
import { createStyleSwitch } from "../rail/style-switch.ts";
import { createActiveTab } from "../rail/tabs/active.ts";
import { createDoneTab } from "../rail/tabs/done.ts";
import { createEditsTab } from "../rail/tabs/edits.ts";
import { createZoom } from "../rail/zoom.ts";
import { createAfterSave } from "../review/after-save.ts";
import { createChoices } from "../review/choices.ts";
import { headingTextFor } from "../review/comment-target.ts";
import { createComments } from "../review/comments.ts";
import { configure as configureExport, createExport } from "../review/export.ts";
import { createRecordBook } from "../review/record-book.ts";
import { blockCandidates } from "../review/reload/block-scan.ts";
import { createOwedScan } from "../review/reload/owed-scan.ts";
import { restoreRailAfterReload } from "../review/reload/rail-marker.ts";
import { configure as configureReplay } from "../review/replay-context.ts";
import { bindElement, cancelQuietPass, isSettling, onSettled, paintChoices } from "../review/replay.ts";
import type { Sync } from "../review/sync/sync-types.ts";
import { createSync } from "../review/sync/sync.ts";
import { createPageStore } from "../storage/page-store.ts";
import { createStore } from "../storage/store.ts";
import { accessParts } from "./access-joins.ts";
import { createAccess } from "./access.ts";
import { VERSION } from "./build-version.ts";
import { FRAMED_REASON, SKIPPED_FRAMED, frameDecision } from "./frame-rule.ts";
import { hostPorts, remountPorts } from "./host-joins.ts";
import { install as keepOnPage } from "./inject.ts";
import { loadWork, noteBlocks, sayError } from "./load-joins.ts";
import { createLoading } from "./loading.ts";
import { pageBreath } from "./page-breath.ts";
import { pageOf } from "./parts.ts";
import type { BootCounters, Ground, Parts } from "./parts.ts";
import { handleOf, publish, unpublish } from "./public-handle.ts";
import type { Handle, NotBooted } from "./public-handle.ts";
import { joinRail } from "./rail-joins.ts";
import { putRailBack, putReaderBack } from "./reader-place.ts";
import { createReaderActivity } from "./reader-activity.ts";
import { clashMessage, replayPorts, watchPage } from "./replay-joins.ts";
import { resolveConfig } from "./script-config.ts";
import type { BootOptions } from "./script-config.ts";
import { createSettledPage } from "./settled-page.ts";
import { createSurfaceKeeper } from "./surface-keeper.ts";
import { startSync, syncOptions } from "./sync-joins.ts";
import { activeTabOptions, doneTabOptions, editsTabOptions } from "./tab-joins.ts";
import { createTakeDown } from "./take-down.ts";
import type { TakeDown } from "./take-down.ts";
import { createThisPage } from "./this-page.ts";

const STATUS_KEPT = 200;

let running: Handle | null = null;
let wasFramed = false;

function build(ground: Ground, startsSync: boolean, down: TakeDown, teardown: () => void): Handle {
  const { doc, win, config, reviewId } = ground;
  const thisPage = createThisPage({ location: () => win.location, title: () => doc.title, addresses: config });
  const counters: BootCounters = { merges: 0, revertChecks: 0, revertReopens: 0, changesPainted: 0, adopted: 0, othersShown: 0 };
  let statusLog: readonly StorageStatus[] = [];
  let knownStyles: StyleDesk | null = null;
  let talksTo: Sync | null = null;
  let isGone = false;
  down.add(() => {
    isGone = true;
  });

  const parts: Parts = {
    ...ground,
    thisPage,
    counters,
    isLocked: () => isGone || access.isReadOnly(),
    get styleSwitch() { return styleSwitch; },
    get store() { return store; },
    get pageStore() { return pageStore; },
    get book() { return book; },
    get rail() { return rail; },
    get comments() { return comments; },
    get activity() { return activity; },
    get access() { return access; },
    get loading() { return loading; },
    get cardsByName() { return cardsByName; },
    get tab() { return tab; },
    get done() { return done; },
    get sync() { return sync; },
    get exporter() { return exporter; },
    get owedScan() { return owedScan; },
    get editing() { return editing; },
    get zoom() { return zoom; },
    get editsTab() { return editsTab; },
    get railState() { return railState; },
    get after() { return after; },
    get styleDesk() { return styleDesk; },
    get conflictToasts() { return conflictToasts; },
    get choices() { return choices; },
    get keeper() { return keeper; },
    get injector() { return injector; },
    get settledPage() { return settledPage; }
  };

  const styleSwitch = createStyleSwitch({
    document: doc,
    window: win,
    reviewId,
    pagePath: () => thisPage.look().path ?? "",
    blocks: () => blockCandidates(doc),
    nameOf: (id) => knownStyles?.nameOf(id) ?? null
  });
  down.add(putReaderBack(win, reviewId, styleSwitch));

  const store = createStore();
  const pageStore = createPageStore(store, thisPage.holds);
  const book = createRecordBook({ store: pageStore, whole: store, reviewId });

  down.add(() => {
    highlights.teardown();
  });
  down.add(() => {
    listeners.offAll();
  });
  const rail = createRail({ store, reviewId, present: config.startsHidden });
  down.add(() => {
    rail.unmount();
  });
  rail.mount();
  const tellFailure = (failure: Failure): void => {
    rail.failures.add(failure);
  };
  const comments = createComments({
    store: pageStore,
    reviewId,
    ...pageOf(parts),
    onFailure: tellFailure,
    onLeave: () => void talksTo?.flushNow("blur")
  });
  down.add(comments.teardown);
  const activity = createReaderActivity({ document: doc, listeners, now: () => Date.now() });
  const access = createAccess(accessParts(parts));

  const loading = createLoading(pageBreath(win), loadWork(parts));
  down.addFirst(loading.stop);
  rail.expectCards(loading.coming());
  const cardsByName = createCardsByName(rail, loading);

  const tab = createActiveTab(activeTabOptions(parts));
  down.add(tab.unmount);
  tab.mount();
  const done = createDoneTab(doneTabOptions(parts, () => talksTo));
  down.add(done.unmount);
  done.mount();

  const sync = createSync(
    syncOptions(parts, (status) => {
      statusLog = [...statusLog, status].slice(-STATUS_KEPT);
    })
  );
  down.addFirst(sync.stop);
  talksTo = sync;
  rail.setRefusalSource(sync.refusalFor);

  const exporter = createExport<HTMLAnchorElement>({
    review: reviewId,
    token: config.token ?? "",
    helperOrigin: config.helper,
    store,
    sync,
    rail,
    document: doc,
    window: win
  });
  configureExport(exporter);

  const owedScan = createOwedScan({
    clock: win,
    scan: () => {
      noteBlocks(doc);
    }
  });
  down.add(owedScan.cancel);
  const editing = createEditing({
    store: pageStore,
    reviewId,
    ...pageOf(parts),
    sync,
    notes: config.notes,
    railTextFocus: () => {
      const { tag, isCardInput } = rail.activeElementInfo();
      return tag === "TEXTAREA" || tag === "INPUT" || isCardInput;
    },
    onFailure: tellFailure
  });
  down.add(editing.teardown);

  bindRailChords({
    document: doc,
    listeners,
    rail,
    isReadOnly: access.isReadOnly,
    isLahes: isInsideOverlay,
    bringBack: () => {
      keeper.bringBack();
    }
  });
  access.arm();

  const zoom = createZoom({
    document: doc,
    window: win,
    blocked: () => rail.isPresenting() || comments.pickMode().active || editing.isEditing() || editing.isInEditState(),
    railOpen: () => !rail.isCollapsed() && !rail.isPresenting()
  });
  down.add(zoom.teardown);
  zoom.bind();

  const editsTab = createEditsTab(editsTabOptions(parts));
  down.add(editsTab.unmount);
  editsTab.mount();
  done.refresh();

  const railState = putRailBack(restoreRailAfterReload(win, reviewId), {
    rail,
    loading,
    hasActed: () => activity.since() < Infinity
  });
  if (rail.isPresenting()) access.present(true);

  loading.whenPlaced(access.placed);
  loading.whenIn(() => {
    rail.expectCards([]);
  });
  loading.start();

  const after = createAfterSave({
    book,
    rail: { ...cardsByName, removeCard: (id) => rail.removeCard(id) },
    sync,
    write: (item) => {
      const refused = tolerateStorageQuota(() => {
        store.write(reviewId, item);
      }, tellFailure);
      return refused ? "refused" : "saved";
    },
    bindElement,
    paintChoices: () => {
      paintChoices();
    },
    refreshOpen: () => {
      tab.refresh();
      editsTab.refresh();
    },
    refreshDone: () => {
      done.refresh();
    },
    oweScan: owedScan.owe
  });
  editing.onChange(after.edit);
  comments.onChange(after.comment);

  const styleDesk = createStyleDesk({
    styles: styleSwitch,
    rail,
    records: book.all,
    mintNote: (words) => comments.mintReadyNote(words, thisPage.now())
  });
  knownStyles = styleDesk;
  styleSwitch.onSettled(() => {
    comments.replaceOpenBoxes();
    rail.refreshScheme();
  });
  comments.onChange(() => {
    if (styleSwitch.isPreviewing()) styleDesk.refresh();
  });
  joinRail(parts);

  down.add(uninstallGuard);
  guardPage({ document: doc, onRestore: (element) => void editing.rebind(element) });
  const conflictToasts = createConflictToasts(clashMessage(parts));
  down.add(cancelQuietPass);
  configureReplay(replayPorts(parts));

  const choices = createChoices<Element>({
    document: doc,
    window: win,
    isDocument: config.documentPage,
    store: pageStore,
    reviewId,
    page: thisPage.now,
    sync,
    rail,
    gate: () => ({
      pickMode: comments.pickMode().active,
      editing: editing.isEditing(),
      editState: editing.isInEditState(),
      mayWrite: !access.isReadOnly() && !sync.isReadOnly(),
      presenting: rail.isPresenting()
    }),
    headingFor: (group) => headingTextFor(group, doc),
    listeners: { registry: listeners, group: GROUP.CHOICES },
    onPress: after.pressed
  });
  down.add(() => {
    choices.unbind();
  });
  choices.arm();
  choices.bind();

  down.add(watchPage(parts));
  const keeper = createSurfaceKeeper(hostPorts(parts));
  down.add(keeper.stop);
  const injector = keepOnPage(remountPorts(parts));
  down.add(injector.teardown);
  injector.start();
  injector.watchForCspRefusal({ helperOrigin: config.helper });

  const settledPage = createSettledPage(parts);
  if (startsSync) startSync(parts);
  else done.readOpenTab();
  const whenSettled = (): void => {
    loading.whenIn(() => {
      if (isSettling()) onSettled(whenSettled);
      else settledPage.settle();
    });
  };
  onSettled(whenSettled);

  return handleOf(parts, () => statusLog, teardown);
}

function missingReview(): Error {
  const { REVIEW, TOKEN } = SCRIPT_ATTR;
  return new Error(
    `LAHE.layer.boot: no review id. The script tag needs ${REVIEW}, ` +
      `as in <script src="..." ${REVIEW}="rev-abc" ${TOKEN}="...">`
  );
}

export function booted(): Handle | null {
  return running;
}

export function skipped(): typeof SKIPPED_FRAMED | null {
  return wasFramed ? SKIPPED_FRAMED : null;
}

export function boot(options: BootOptions = {}): Handle | NotBooted {
  const doc = options.document ?? document;
  const win = options.window ?? window;
  const config = resolveConfig(doc, options, options.script);
  if (frameDecision(win, config.frames).skip) {
    wasFramed = true;
    return { booted: false, skipped: SKIPPED_FRAMED, reason: FRAMED_REASON, version: VERSION };
  }
  const { review: reviewId } = config;
  if (!reviewId) throw missingReview();
  if (running) return running;

  const down = createTakeDown();
  const goAway = (): void => {
    const errors = down.run();
    unpublish(win, handle);
    if (running === handle) running = null;
    if (errors.length > 0) throw errors[0];
  };
  const start = (): Handle => {
    try {
      return build({ doc, win, config, reviewId }, options.startSync !== false, down, goAway);
    } catch (error) {
      down.run().forEach(sayError);
      throw error;
    }
  };
  const handle = start();
  running = handle;
  publish(win, doc, handle);
  return handle;
}
