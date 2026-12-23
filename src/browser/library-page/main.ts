/*
 * read-when: Changing what a press, a key or an answer does on the Library page, or how the page starts.
 * not-for: Which cards and rows are shown; see view-model.ts.
 */

import { CATALOG } from "../../contract/library.ts";
import { CATALOG_TOKEN_META } from "../../contract/routes.ts";
import { handoffFor } from "./agents.ts";
import { afterOpen, afterRename, afterRequest, afterStar, beginOpen, beginRename, beginStar, popupBlocked, tabFor } from "./answers.ts";
import type { OpenResult } from "./answers.ts";
import { decide } from "./clicks.ts";
import type { Choice, OpenBody } from "./clicks.ts";
import { copyText } from "./copy-text.ts";
import { createPageDrawer } from "./draw-page.ts";
import type { PageElements } from "./draw-page.ts";
import { createFocusKeeper } from "./focus.ts";
import { createHelperClient } from "./helper-client.ts";
import type { ListAnswer } from "./helper-client.ts";
import type { Library } from "./library.ts";
import { createListAsker } from "./list-asker.ts";
import type { Verdict } from "./list-asker.ts";
import { createListReader } from "./list-reader.ts";
import {
  afterList,
  beginEdit,
  cancelEdit,
  forgetDraft,
  initialState,
  nameToSend,
  shouldPoll,
  targetKey,
  withCardMore,
  withCopied,
  withDialog,
  withDraft,
  withExpanded,
  withFetch,
  withMenu,
  withMoreDrawn,
  withNote,
  withPagesOpen,
  withPanel,
  withProject,
  withQuery,
  withShowMissing
} from "./state.ts";
import type { ClickAction, PageState, RenameTarget } from "./state.ts";
import { build, searchLibrary } from "./view-model.ts";
import type { SearchHits } from "./view-model.ts";
import { LIST_UNREADABLE, TOKEN_MISSING } from "./wording.ts";

const ACTS = [
  "open",
  "pickup",
  "launch",
  "menu",
  "star",
  "rename",
  "rename-session",
  "pages",
  "more",
  "handoff",
  "copy",
  "close-panel",
  "show-missing",
  "hide-missing",
  "reload",
  "move",
  "read",
  "cancel"
] as const;
type Act = (typeof ACTS)[number];

const QUARTER_HOUR_MS = 15 * 60 * 1000;
const NEAR_END = "0px 0px 800px 0px";

function actOf(value: string | null): Act | null {
  return ACTS.find((act) => act === value) ?? null;
}

function clickActionOf(value: string | null): ClickAction {
  return value === "pickup" || value === "launch" ? value : "open";
}

function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = (): void => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });
}

function cardIdAt(node: Element): string {
  return node.closest("details")?.getAttribute("data-session") ?? "";
}

function targetOf(input: HTMLInputElement): RenameTarget {
  const named = input.getAttribute("data-rename") ?? "";
  if (!named.startsWith("session:")) return { kind: "review", review: named };
  return { kind: "session", session: named.slice("session:".length), card: cardIdAt(input) };
}

function nameKey(target: RenameTarget): string {
  switch (target.kind) {
    case "review":
      return target.review + ":rename";
    case "session":
      return "session:" + target.card + ":rename";
  }
}

function renameBody(target: RenameTarget, name: string): object {
  switch (target.kind) {
    case "review":
      return { review: target.review, name };
    case "session":
      return { session: target.session, name };
  }
}

function renameField(node: EventTarget | null): HTMLInputElement | null {
  return node instanceof HTMLInputElement && node.hasAttribute("data-rename") ? node : null;
}

function pageElements(): PageElements | null {
  const agent = document.getElementById("lahe-catalog-agent");
  const search = document.getElementById("lahe-catalog-search");
  const project = document.getElementById("lahe-catalog-project");
  const banner = document.getElementById("lahe-catalog-banner");
  const main = document.getElementById("lahe-catalog-main");
  const dialog = document.getElementById("lahe-catalog-confirm");
  if (agent === null || banner === null || main === null) return null;
  if (!(search instanceof HTMLInputElement) || !(project instanceof HTMLSelectElement) || !(dialog instanceof HTMLDialogElement)) return null;
  return { agent, search, project, banner, main, dialog };
}

function start(elements: PageElements, token: string): void {
  const { search, project, banner, main, dialog } = elements;
  const client = createHelperClient(token, (path, init) => window.fetch(path, init));
  const reader = createListReader(nextTask);
  const drawer = createPageDrawer(elements);
  const keeper = createFocusKeeper(document, () => !dialog.open);
  const settled = new WeakSet<HTMLInputElement>();

  let library: Library | null = null;
  let state: PageState = withQuery(initialState(), search.value);
  let hits: SearchHits | null = null;
  let drawing = false;
  let drawnInQuarter = 0;
  let pointerDown = false;

  const asker = createListAsker({
    stamp: reader.stamp,
    ask: client.list,
    take,
    later: (run) => {
      const timer = window.setTimeout(run, CATALOG.POLL_MS);
      return () => {
        window.clearTimeout(timer);
      };
    }
  });

  const sentinelWatch = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        sentinelWatch.disconnect();
        update(withMoreDrawn(state));
      }
    },
    { rootMargin: NEAR_END }
  );

  function currentHits(): SearchHits | null {
    if (library === null || state.query.trim() === "") return null;
    if (hits?.library !== library || hits.query !== state.query) hits = searchLibrary(library, state.query, hits);
    return hits;
  }

  function draw(): void {
    const now = Date.now();
    drawnInQuarter = Math.floor(now / QUARTER_HOUR_MS);
    const view = build(library, state, now, {}, currentHits());
    drawing = true;
    try {
      keeper.around(() => {
        drawer.draw(view, state.project);
      });
    } finally {
      drawing = false;
    }
    sentinelWatch.disconnect();
    const last = main.lastElementChild;
    if (view.unfinished && last !== null) sentinelWatch.observe(last);
  }

  function update(next: PageState): void {
    if (next === state) return;
    state = next;
    draw();
  }

  async function take(answer: ListAnswer, listNumber: number): Promise<Verdict> {
    const before = state;
    let isNew = false;
    if (!answer.ok) {
      state = withFetch(state, answer);
    } else {
      const read = await reader.read(answer.text);
      if (read.kind === "ask-whole") return "again";
      if (read.kind === "unreadable") {
        state = withFetch(state, { ok: false, reason: "refused", status: 200, code: null, message: LIST_UNREADABLE, remedy: null });
      } else {
        if (read.kind === "new") {
          library = read.library;
          isNew = true;
        }
        state = afterList(withFetch(state, { ok: true }), listNumber);
      }
    }
    const newQuarter = Math.floor(Date.now() / QUARTER_HOUR_MS) !== drawnInQuarter;
    if (isNew || state !== before || newQuarter) draw();
    return shouldPoll(state) ? "go-on" : "stop";
  }

  function refresh(): void {
    void asker.refresh();
  }

  function open(reviewId: string, body: OpenBody, wantsTab: boolean): void {
    if (library === null) return;
    let tab: Window | null = null;
    if (wantsTab) {
      tab = window.open("about:blank", "_blank");
      if (tab === null) {
        update(popupBlocked(state, reviewId, Date.now()));
        return;
      }
      keeper.awayInTab();
      try {
        tab.opener = null;
      } catch (error) {
        console.warn(error);
      }
    }
    update(beginOpen(state, library, reviewId, { handoff: body.handoff, tab: wantsTab }));
    void client.post("catalog.open", body).then((answer) => {
      let result: OpenResult = answer;
      if (tab !== null) {
        const ordered = tabFor(answer);
        if (ordered.tab.kind === "go") tab.location.href = ordered.tab.url;
        else tab.close();
        result = ordered.result;
      }
      if (library !== null) update(afterOpen(state, library, reviewId, result, Date.now()));
      refresh();
    });
  }

  function act(reviewId: string, action: ClickAction, choice: Choice = {}): void {
    const decision = decide(library, state, reviewId, action, choice);
    switch (decision.kind) {
      case "none":
        return;
      case "handoff":
        keeper.ask(reviewId + ":copy");
        update(withDialog(withPanel(state, reviewId, "no_agent"), null));
        return;
      case "already":
        update(withNote(state, reviewId, { text: decision.text, tone: "info", untilAnswered: true }, Date.now()));
        return;
      case "confirm":
        update(withDialog(state, reviewId, decision.action));
        return;
      case "request":
        update(withDialog(state, null));
        void client.post("catalog.request", decision.body).then((answer) => {
          if (library !== null) update(afterRequest(state, library, reviewId, decision.body.action, answer, Date.now()));
          refresh();
        });
        return;
      case "open":
        update(withDialog(state, null));
        open(reviewId, decision.body, decision.tab);
        return;
    }
  }

  function star(reviewId: string, starred: boolean): void {
    update(beginStar(state, reviewId));
    void client.post("catalog.star", { review: reviewId, starred }).then((answer) => {
      update(afterStar(state, reviewId, starred, answer, Date.now(), asker.nextNumber()));
      refresh();
    });
  }

  function startRename(target: RenameTarget): void {
    const inputKey = nameKey(target) + "-input";
    keeper.ask(inputKey);
    update(beginEdit(state, target));
  }

  function closeField(target: RenameTarget): void {
    const field = state.renaming;
    const isOpen = field !== null && targetKey(field) === targetKey(target);
    update(isOpen ? cancelEdit(state) : forgetDraft(state, target));
  }

  function commit(input: HTMLInputElement): void {
    const target = targetOf(input);
    const name = nameToSend(input.value, input.getAttribute("data-current") ?? "", input.getAttribute("data-original") ?? "");
    if (name === null) {
      closeField(target);
      return;
    }
    update(beginRename(state, target, name));
    void client.post("catalog.rename", renameBody(target, name)).then((answer) => {
      update(afterRename(state, target, name, answer, Date.now(), asker.nextNumber()));
      refresh();
    });
  }

  function copyMessage(reviewId: string): void {
    const entry = library?.byReview.get(reviewId);
    if (library === null || entry === undefined) return;
    const message = handoffFor(entry.session, library.stateDir);
    void copyText<HTMLTextAreaElement>(message, { clipboard: navigator.clipboard, document }).then((copied) => {
      update(withCopied(state, reviewId, copied));
    });
  }

  function press(chosen: Act, pressed: HTMLButtonElement): void {
    const id = pressed.getAttribute("data-review") ?? "";
    const expanded = pressed.getAttribute("aria-expanded") === "true";
    switch (chosen) {
      case "open":
        act(id, "open");
        return;
      case "pickup":
      case "launch":
        update(withMenu(state, null));
        act(id, chosen);
        return;
      case "menu":
        if (!expanded) keeper.ask(id + ":pickup");
        update(withMenu(state, expanded ? null : id));
        return;
      case "star":
        star(id, pressed.getAttribute("aria-pressed") !== "true");
        return;
      case "rename":
        startRename({ kind: "review", review: id });
        return;
      case "rename-session":
        startRename({ kind: "session", session: pressed.getAttribute("data-session") ?? "", card: cardIdAt(pressed) });
        return;
      case "pages":
        update(withPagesOpen(state, id, !expanded));
        return;
      case "more":
        update(withCardMore(state, pressed.getAttribute("data-card") ?? "", !expanded));
        return;
      case "handoff":
        keeper.ask(id + ":copy");
        update(withPanel(state, id, pressed.closest(".lib-note") === null ? "no_agent" : "refused"));
        return;
      case "copy":
        copyMessage(id);
        return;
      case "close-panel":
        update(withPanel(state, null));
        return;
      case "show-missing":
        update(withShowMissing(state, true));
        return;
      case "hide-missing":
        update(withShowMissing(state, false));
        return;
      case "reload":
        window.location.reload();
        return;
      case "move":
        act(id, clickActionOf(pressed.getAttribute("data-action")), { confirmed: true });
        return;
      case "read":
        act(id, "open", { read: true });
        return;
      case "cancel":
        update(withDialog(state, null));
        return;
    }
  }

  function onClick(event: MouseEvent): void {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const header = target.closest("summary");
    const control = target.closest("button, input");
    if (header !== null) {
      event.preventDefault();
      const typing = event.detail === 0 && renameField(document.activeElement) !== null;
      if (control === null && !typing) {
        const card = header.parentElement;
        if (card !== null) update(withExpanded(state, cardIdAt(header), !card.hasAttribute("open")));
      }
    }
    if (!(control instanceof HTMLButtonElement) || control.disabled) return;
    const pressed = actOf(control.getAttribute("data-act"));
    if (pressed !== null) press(pressed, control);
  }

  main.addEventListener("click", onClick);
  banner.addEventListener("click", onClick);
  dialog.addEventListener("click", onClick);
  dialog.addEventListener("close", () => {
    update(withDialog(state, null));
  });
  document.addEventListener(
    "pointerdown",
    () => {
      pointerDown = true;
    },
    true
  );
  for (const ended of ["pointerup", "pointercancel"] as const) {
    document.addEventListener(
      ended,
      () => {
        pointerDown = false;
      },
      true
    );
  }
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || state.menu === null) return;
    keeper.ask(state.menu + ":menu");
    update(withMenu(state, null));
  });
  main.addEventListener("input", (event) => {
    const input = renameField(event.target);
    if (input !== null) state = withDraft(state, targetOf(input), input.value);
  });
  main.addEventListener("keydown", (event) => {
    const input = renameField(event.target);
    if (input === null || (event.key !== "Enter" && event.key !== "Escape")) return;
    event.preventDefault();
    const target = targetOf(input);
    settled.add(input);
    keeper.ask(nameKey(target));
    if (event.key === "Enter") {
      commit(input);
      return;
    }
    event.stopPropagation();
    closeField(target);
  });
  main.addEventListener("focusout", (event) => {
    const input = renameField(event.target);
    if (input === null || drawing || settled.has(input) || !input.isConnected) return;
    settled.add(input);
    const later = (): void => {
      window.setTimeout(() => {
        commit(input);
      }, 0);
    };
    if (pointerDown) document.addEventListener("pointerup", later, { capture: true, once: true });
    else later();
  });
  search.addEventListener("input", () => {
    update(withQuery(state, search.value));
  });
  project.addEventListener("change", () => {
    update(withProject(state, project.value));
  });

  Reflect.set(window, "__laheCatalogPollNow", () => asker.refresh());
  draw();
  refresh();
}

const elements = pageElements();
if (elements !== null) {
  const token = document.querySelector('meta[name="' + CATALOG_TOKEN_META + '"]')?.getAttribute("content") ?? "";
  if (token === "") {
    const status = document.getElementById("lahe-catalog-status");
    if (status !== null) status.textContent = TOKEN_MISSING;
  } else {
    start(elements, token);
  }
}
