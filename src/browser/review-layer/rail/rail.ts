/*
 * read-when: Changing what the rail is made of, or what happens when it is built again.
 */

import { OVERLAY_ROOT_ID } from "../../../contract/markers.ts";
import { shared as sharedHighlights } from "../protection/highlight.ts";
import { SCHEME_ATTR } from "../protection/surface-names.ts";
import { createCardList } from "./card-list.ts";
import type { CardList } from "./card-list.ts";
import { createChipRows } from "./chip-rows.ts";
import type { ChipRows } from "./chip-rows.ts";
import { pageClipboard } from "./clipboard.ts";
import type { ClipboardPort } from "./clipboard.ts";
import { setAttribute } from "./elements.ts";
import { createFailureList } from "./failure-list.ts";
import type { FailureBook } from "./failure-list.ts";
import { FOLD_ALL } from "./head-menu.ts";
import type { MenuChoice } from "./head-menu.ts";
import { heldNow } from "./held-queue.ts";
import { createListeners } from "./listener-list.ts";
import { createOverdueNotice } from "./overdue-notice.ts";
import { createPopovers } from "./popover.ts";
import { createRailDraw } from "./rail-draw.ts";
import type { RailDraw } from "./rail-draw.ts";
import { buildFrame, ensureSheet } from "./rail-frame.ts";
import type { RailParts } from "./rail-frame.ts";
import { createRailMemory } from "./rail-memory.ts";
import { createRailMessages } from "./rail-messages.ts";
import { TAB, TABS } from "./rail-names.ts";
import { sessionOf, tickClock, toastClock } from "./rail-options.ts";
import type { BuiltRail, RailOptions } from "./rail-options.ts";
import { createPieces } from "./rail-pieces.ts";
import { createRefresh } from "./rail-refresh.ts";
import { createRailReport, geometryOf, toastReading } from "./rail-report.ts";
import { createRailSearch } from "./rail-search.ts";
import { createRailSize } from "./rail-size.ts";
import type { RailAction, StyleHandlers } from "./rail-types.ts";
import { createRailView } from "./rail-view.ts";
import { clampRailWidth } from "./rail-width.ts";
import type { PanelView } from "./style-panel.ts";
import { stylePanelReading } from "./style-report.ts";
import { createToastStack } from "./toast-stack.ts";

export function createRail(options: RailOptions = {}): BuiltRail {
  const doc = options.document ?? ("document" in globalThis ? document : null);
  const win = doc?.defaultView ?? null;
  const store = options.store ?? null;
  const reviewId = options.reviewId ?? null;
  const highlights = options.highlights ?? sharedHighlights;
  const memory = createRailMemory(store, reviewId);
  const popovers = createPopovers();
  const toasts = createToastStack(toastClock(win));
  const search = createRailSearch();
  const activated = createListeners<[string]>();
  const folded = createListeners<[string, boolean, boolean]>();
  const closers: ((id: string, action: "done") => void)[] = [];
  const actions = new Map<RailAction, () => unknown>();
  let drawn: RailParts | null = null;
  let chips: ChipRows | null = null;
  let mounted = false;
  let styles: { readonly available: boolean; readonly view: PanelView | null } = { available: false, view: null };
  let styleHandlers: StyleHandlers = {};
  let pdfEnabled = true;

  const parts = (): RailParts | null => drawn;
  const clipboard = (): ClipboardPort | null => options.clipboard ?? pageClipboard(doc);
  const act = (action: RailAction): unknown => actions.get(action)?.() ?? null;
  const size = createRailSize(memory, parts, () => highlights.surface().host, () => {
    cards.widthChanged();
  });
  const refresh = createRefresh(
    () => heldNow(store, reviewId),
    (what) => {
      drawTally();
      if (what === "record") draw.hold();
    }
  );
  const view = createRailView({
    memory,
    popovers,
    highlights,
    search,
    size,
    parts,
    drawTally,
    startsHidden: options.present === true,
    cards: () => cards
  });
  const messages = createRailMessages({
    store,
    reviewId,
    refresh,
    view,
    parts,
    clipboard,
    now: options.now ?? Date.now,
    timers: options.timers ?? tickClock(win),
    failures: () => failures,
    draw: () => draw,
    cards: () => cards,
    released: () => act("hold-release"),
    notice: createOverdueNotice(
      options.sessionStorage ?? sessionOf(win),
      reviewId,
      (spec) => toasts.show(spec),
      () => view.setCollapsed(false, true)
    )
  });
  const failures: FailureBook = createFailureList(store && reviewId ? { store, reviewId } : null, {
    chips: () => drawn?.chips.draw(failures.list()),
    standing: messages.standingChanged
  });
  const cards: CardList = createCardList({
    memory,
    page: doc,
    held: () => refresh.held(),
    facts: () => messages.facts(),
    changed: (what) => {
      refresh.changed(what);
    },
    activate: (id) => {
      activated.tell(id);
    },
    folded: (id, isFolded, more) => {
      folded.tell(id, isFolded, more);
    },
    close: (id) => {
      for (const run of [...closers]) run(id, "done");
    },
    canClose: () => closers.length > 0,
    isStored: (id) => !store || !reviewId || store.readItem(reviewId, id) !== null
  });
  const draw: RailDraw = createRailDraw({
    parts,
    fresh: view.fresh,
    tab: () => view.currentTab(),
    filter: () => memory.read().filter,
    tally: () => cards.tally(),
    coming: () => cards.coming(),
    held: () => refresh.held(),
    pillWait: () => messages.pillWait(),
    surface: () => highlights.surface()
  });

  function drawTally(): void {
    draw.tally();
    search.filterChanged(memory.read().filter);
  }

  function batched<Args extends readonly unknown[], T>(run: (...args: Args) => T): (...args: Args) => T {
    return (...args) => refresh.batch(() => run(...args));
  }

  function choose(choice: MenuChoice): void {
    if (choice === "present") view.setPresenting(true);
    else if (choice === "shortcuts") drawn?.shortcuts.open();
    else if (choice === "copy" || choice === "export") act(choice);
    else refresh.batch(() => cards.setCardsCollapsed(view.currentTab(), choice === FOLD_ALL.COLLAPSE));
  }

  function rowsOf(page: Document): ChipRows {
    const writeText = (text: string): Promise<void> => clipboard()?.writeText(text) ?? Promise.reject(new Error("no clipboard"));
    return createChipRows(page, { writeText }, { act, dismiss: (code) => failures.dismiss(code) });
  }

  function build(page: Document, into: ShadowRoot | HTMLElement): RailParts {
    chips ??= rowsOf(page);
    const kept = { popovers, toasts, chips };
    return buildFrame(page, {
      into,
      scheme: highlights.pageScheme(),
      collapse: () => view.setCollapsed(true, true),
      end: () => {
        if (!drawn?.end.isRunning()) act("end");
      },
      pieces: (shadow, rail) =>
        createPieces(page, shadow, rail, kept, {
          act,
          choose,
          sendKey: messages.sendKey,
          copyFromDot: messages.copyFromDot,
          copyHandoff: () => void messages.copyHandoff(),
          dismissRefusal: () => messages.dismissRefusal(),
          flipHold: messages.flipHold,
          open: () => view.setCollapsed(false, true),
          endShown: (open) => {
            if (open) view.setCollapsed(false, false);
            else view.asTheReviewerKeepsIt();
          },
          movePill: (pill) => {
            memory.change({ pill });
            drawn?.pill.place(pill);
          },
          filter: (pick) => view.setActiveFilter(pick),
          search: (tab, typed) => view.setSearch(tab, typed),
          select: (tab) => view.selectTab(tab),
          styles: () => styleHandlers,
          width: size
        })
    });
  }

  function drawAll(frame: RailParts, page: Window & typeof globalThis): void {
    frame.shadow.addEventListener("focusout", () => {
      cards.focusLeft();
      drawTally();
    });
    page.addEventListener("resize", cards.widthChanged);
    refresh.batch(() => {
      cards.mount(frame.shadow, frame.panes, popovers);
    });
    search.mount(page, frame.panes, frame.heads, memory.read().filter);
    frame.chips.draw(failures.list());
    draw.holdAndEverySend();
    messages.drawStatus();
    drawTally();
    view.drawCollapsed();
    frame.styles.draw(styles.available, styles.view);
    frame.pdf.setEnabled(pdfEnabled);
    frame.shortcuts.draw();
    highlights.setHidden(view.isPresenting());
    toasts.mount(frame.toasts);
    frame.pill.place(memory.read().pill);
    size.apply();
    messages.rebuilt();
  }

  return {
    ...cards,
    ...view,
    ...messages,
    ...createRailReport({ parts, cardNode: (id) => cards.cardNode(id), chipCodes: () => failures.list().map((chip) => chip.code) }),
    TAB,
    TABS,
    failures,
    mount: () => {
      const rootId = OVERLAY_ROOT_ID;
      if (mounted) return { rootId };
      mounted = true;
      failures.reload();
      messages.mounted(true);
      const { root, host } = doc ? highlights.surface() : { root: null, host: null };
      const into = root ?? host;
      if (!doc || !win || !into) return { rootId, headless: true };
      drawn = build(doc, into);
      drawAll(drawn, win);
      return { rootId };
    },
    unmount: () => {
      popovers.closeAll();
      search.unmount();
      drawn?.end.drop();
      toasts.unmount();
      drawn?.pill.release();
      win?.removeEventListener("resize", cards.widthChanged);
      cards.unmount();
      drawn?.host.remove();
      drawn = null;
      mounted = false;
      messages.mounted(false);
    },
    isMounted: () => mounted,
    ensureStyleSheet: (key, css) => drawn && ensureSheet(drawn.shadow, key, css),
    refreshScheme: () => {
      if (!drawn) return null;
      if (!drawn.styles.isOpen()) popovers.closeAll();
      const scheme = highlights.refreshScheme();
      setAttribute(drawn.host, SCHEME_ATTR, scheme);
      return scheme;
    },
    collapse: (next) => view.setCollapsed(next ?? !view.isCollapsed(), true),

    batchCards: (run) => refresh.batch(run),
    expectCards: batched(cards.expectCards),
    upsertCard: batched(cards.upsertCard),
    removeCard: batched(cards.removeCard),
    releaseCard: batched(cards.releaseCard),
    setCardState: batched(cards.setCardState),
    setCardCollapsed: batched(cards.setCardCollapsed),
    setCardsCollapsed: batched(cards.setCardsCollapsed),
    onCardActivate: activated.add,
    onCardCollapse: folded.add,
    onCardClose: (run) => {
      closers.push(run);
      cards.redraw();
      return () => {
        const at = closers.indexOf(run);
        if (at !== -1) closers.splice(at, 1);
        cards.redraw();
      };
    },
    onAction: (name, run) => {
      actions.set(name, run);
      return () => {
        actions.delete(name);
      };
    },
    onStylePanel: (handlers) => {
      styleHandlers = handlers;
      return () => {
        styleHandlers = {};
      };
    },
    showToast: (spec) => toasts.show(spec),
    dismissToast: (id, reason) => toasts.dismiss(id, reason),
    toastInfo: () => toastReading(toasts, drawn),
    toastDuration: (ms) => toasts.duration(ms),
    promptEndReview: (prompt) => drawn?.end.ask(prompt) ?? Promise.resolve({ confirmed: false, result: null }),
    setPdfEnabled: (enabled) => {
      pdfEnabled = enabled;
      drawn?.pdf.setEnabled(enabled);
      return enabled;
    },
    setStyleAvailable: (available) => {
      styles = { ...styles, available };
      drawn?.styles.draw(available, styles.view);
      return available;
    },
    setStyleView: (next) => {
      styles = { ...styles, view: next };
      drawn?.styles.draw(styles.available, next);
      return next;
    },

    geometry: () => geometryOf(drawn),
    stylePanelInfo: () => stylePanelReading(drawn, styles.available, styles.view),
    filterPopoverIsOpen: (tab) => drawn?.heads[tab].isFilterOpen() === true,
    width: () => (drawn ? Math.round(size.current()) : null),
    railAllowance: () => size.allowance(),
    setWidth: (width, how) => {
      size.set(width === null ? null : clampRailWidth(width, size.viewport()), how?.persist !== false);
      return drawn && clampRailWidth(size.chosen(), size.viewport());
    },
    focusGrip: () => {
      drawn?.grip.node.focus();
      return drawn !== null && drawn.shadow.activeElement === drawn.grip.node;
    },
    menuIsOpen: () => drawn?.menu.isOpen() === true,
    openMenu: () => drawn?.menu.open(),
    closeMenu: () => drawn?.menu.close(),
    openStylePanel: () => drawn?.styles.open() === true,
    clickStyleAsk: () => {
      const ask = drawn?.styles.node.querySelector<HTMLElement>(".stylepanel__acts .refusal__btn");
      ask?.click();
      return ask ? true : null;
    }
  };
}

export const shared: BuiltRail = createRail();
