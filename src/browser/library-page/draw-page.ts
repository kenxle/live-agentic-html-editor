/*
 * read-when: Changing what the Library page draws around its rows: the header line, banner, projects, sections, cards or confirm dialog.
 */

import { createBlockDrawer } from "./blocks.ts";
import type { Block } from "./blocks.ts";
import { drawRow, rowDrawnFrom, waitingMark } from "./draw-row.ts";
import { button, element } from "./elements.ts";
import type { Child } from "./elements.ts";
import type { RowView } from "./row-view.ts";
import type { BannerView, CardView, DialogView, LibraryView, MissingView, SectionView } from "./view-model.ts";
import { TEXT } from "./wording.ts";

export interface PageElements {
  readonly agent: HTMLElement;
  readonly search: HTMLInputElement;
  readonly project: HTMLSelectElement;
  readonly banner: HTMLElement;
  readonly main: HTMLElement;
  readonly dialog: HTMLDialogElement;
}

export function pageElements(): PageElements | null {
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

export interface PageDrawer {
  readonly draw: (view: LibraryView, project: string) => void;
}

function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

function setAttribute(node: Element, name: string, value: string): void {
  if (node.getAttribute(name) !== value) node.setAttribute(name, value);
}

function fixed(key: string, drawnFrom: string, draw: () => HTMLElement): Block {
  return { key, drawnFrom, draw };
}

function rowBlock(row: RowView): Block {
  return fixed("row:" + row.id, rowDrawnFrom(row), () => drawRow(row));
}

function cardName(card: CardView): HTMLElement {
  const { name } = card;
  const key = "session:" + card.id;
  const label = TEXT.RENAME + ": ";
  if (name.editing !== null) {
    return element("span", { class: "lib-card-title" }, [
      element("input", {
        type: "text",
        class: "lib-rename-input",
        "data-rename": "session:" + card.session,
        "data-key": key + ":rename-input",
        "data-current": name.text,
        "data-original": name.original,
        value: name.editing.typed,
        maxlength: "80",
        "aria-label": label + name.original,
        placeholder: name.original
      })
    ]);
  }
  return element("span", { class: "lib-card-title" }, [
    card.canRename
      ? element(
          "button",
          {
            type: "button",
            class: "lib-card-name",
            "data-act": "rename-session",
            "data-session": card.session,
            "data-key": key + ":rename",
            "aria-label": label + name.text,
            title: TEXT.RENAME
          },
          [name.text]
        )
      : element("span", {}, [name.text]),
    name.renamed ? element("span", { class: "lib-card-original" }, [name.original]) : null
  ]);
}

function cardHeader(card: CardView): HTMLElement {
  return element("summary", { "data-key": "card:" + card.id }, [
    element("span", { class: "lib-chev", "aria-hidden": "true" }),
    cardName(card),
    element("span", { class: "lib-card-meta" }, [
      ...card.projects.map((project) => element("span", { class: "lib-project" }, [project])),
      element("span", {}, [card.reviewsText]),
      card.watched
        ? element("span", { class: "lib-card-watch" }, [element("span", { class: "lib-badge", "data-badge": "watching" }, [card.watchText])])
        : element("span", { class: "lib-card-watch" }, [card.watchText]),
      card.waitingText === null ? null : waitingMark(card.waitingText),
      element("span", {}, [card.lastText])
    ])
  ]);
}

function headerDrawnFrom(card: CardView): string {
  if (card.name.editing !== null) return "editing";
  return JSON.stringify([card.name, card.canRename, card.projects, card.reviewsText, card.watched, card.watchText, card.waitingText, card.lastText]);
}

export function createPageDrawer(elements: PageElements): PageDrawer {
  const { agent, project: projects, banner, main, dialog } = elements;
  const blocks = createBlockDrawer();
  let bannerText: string | null = null;
  let dialogFrom: string | null = null;
  let projectNames = "";

  function rowList(rows: readonly RowView[]): Block {
    return {
      key: "rows",
      drawnFrom: "",
      draw: () => element("ul", { class: "lib-rows" }),
      fill: (list) => {
        blocks.sync(list, rows.map(rowBlock));
      }
    };
  }

  function cardParts(card: CardView): readonly Block[] {
    const parts: Block[] = [fixed("header", headerDrawnFrom(card), () => cardHeader(card))];
    if (card.notes.length > 0) {
      parts.push(
        fixed("notes", JSON.stringify(card.notes), () =>
          element(
            "div",
            { class: "lib-card-notes" },
            card.notes.map((note) => element("p", { class: "lib-line", "data-tone": note.tone }, [note.text]))
          )
        )
      );
    }
    parts.push(rowList(card.rows));
    const more = card.more;
    if (more !== null) {
      parts.push(
        fixed("more", JSON.stringify(more), () =>
          element("p", { class: "lib-card-more" }, [
            button(more.text, {
              "data-act": "more",
              "data-card": card.id,
              "data-key": "more:" + card.id,
              "data-quiet": "true",
              "data-disclosure": "true",
              "aria-expanded": more.expanded ? "true" : "false"
            })
          ])
        )
      );
    }
    return parts;
  }

  function cardBlock(card: CardView): Block {
    return {
      key: "card:" + card.id,
      drawnFrom: "",
      draw: () => element("details", { class: "lib-card", "data-session": card.id }),
      fill: (node) => {
        if (node.hasAttribute("open") !== card.open) node.toggleAttribute("open", card.open);
        blocks.sync(node, cardParts(card));
      }
    };
  }

  function sectionBlock(section: SectionView): Block {
    const subtitle = section.subtitle;
    return {
      key: "section:" + section.id,
      drawnFrom: "",
      draw: () => element("section", { class: "lib-section", "data-section": section.id }),
      fill: (node) => {
        blocks.sync(node, [
          fixed("heading", section.heading, () => element("h2", {}, [section.heading])),
          ...(subtitle === null ? [] : [fixed("subtitle", subtitle, () => element("p", { class: "lib-section-sub" }, [subtitle]))]),
          ...section.cards.map(cardBlock)
        ]);
      }
    };
  }

  function missingBlock(missing: MissingView): Block {
    if (!missing.shown) {
      return fixed("missing-toggle", missing.toggleText, () =>
        element("p", { class: "lib-missing-toggle" }, [
          button(missing.toggleText, { "data-act": "show-missing", "data-key": "missing:toggle", "data-quiet": "true" })
        ])
      );
    }
    return {
      key: "section:missing",
      drawnFrom: "",
      draw: () => element("section", { class: "lib-section lib-missing", "data-section": "missing" }),
      fill: (node) => {
        blocks.sync(node, [
          fixed("head", missing.heading, () =>
            element("div", { class: "lib-section-head" }, [
              element("h2", {}, [missing.heading]),
              button(TEXT.HIDE, { "data-act": "hide-missing", "data-key": "missing:toggle", "data-quiet": "true" })
            ])
          ),
          rowList(missing.rows)
        ]);
      }
    };
  }

  function mainBlocks(view: LibraryView): readonly Block[] {
    const list: Block[] = [];
    const { notice, message } = view;
    if (notice !== null) list.push(fixed("notice", notice, () => element("p", { class: "lib-notice" }, [notice])));
    if (message !== null) {
      list.push(
        fixed("message:" + message.kind, message.text, () =>
          element(
            "p",
            {
              class: "lib-quiet",
              id: message.kind === "loading" ? "lahe-catalog-status" : null,
              "data-state": message.kind === "loading" ? null : message.kind
            },
            [message.text]
          )
        )
      );
    }
    list.push(...view.sections.map(sectionBlock));
    if (view.missing !== null) list.push(missingBlock(view.missing));
    if (view.unfinished) list.push(fixed("sentinel", "", () => element("div", { "aria-hidden": "true" })));
    return list;
  }

  function drawProjects(names: readonly string[], chosen: string): void {
    const wanted = JSON.stringify(names);
    if (wanted !== projectNames) {
      projectNames = wanted;
      projects.replaceChildren(
        element("option", { value: "" }, [TEXT.ALL_PROJECTS]),
        ...names.map((name) => element("option", { value: name }, [name]))
      );
    }
    if (projects.value !== chosen) projects.value = chosen;
    if (projects.hidden !== (names.length === 0)) projects.hidden = names.length === 0;
  }

  function drawBanner(view: BannerView | null): void {
    if (view === null) {
      if (bannerText !== null) banner.replaceChildren();
      bannerText = null;
      return;
    }
    if (view.text === bannerText) return;
    bannerText = view.text;
    const kids: Child[] = [element("p", {}, [view.text])];
    if (view.reload) kids.push(button(TEXT.RELOAD, { "data-act": "reload", "data-key": "banner:reload", "data-primary": "true" }));
    banner.replaceChildren(element("div", { class: "lib-banner-box", "data-tone": view.tone }, kids));
  }

  function dialogButton(view: DialogView, act: "move" | "read" | "cancel", label: string): HTMLButtonElement {
    return button(label, {
      "data-act": act,
      "data-review": view.review,
      "data-action": view.action,
      "data-key": "dialog:" + act,
      "data-primary": act === "move" ? "true" : null,
      "data-quiet": act === "cancel" ? "true" : null
    });
  }

  function drawDialog(view: DialogView | null): void {
    if (view === null) {
      dialogFrom = null;
      if (dialog.open) dialog.close();
      if (dialog.firstChild !== null) dialog.replaceChildren();
      return;
    }
    const from = JSON.stringify(view);
    if (from === dialogFrom && dialog.open) return;
    dialogFrom = from;
    const move = dialogButton(view, "move", TEXT.CONFIRM_MOVE);
    const kids: Child[] = [
      element("h2", { id: "lahe-catalog-confirm-title" }, [TEXT.CONFIRM_TITLE]),
      element("p", { class: "lib-dialog-status" }, [view.status]),
      element("p", { class: "lib-dialog-body" }, [view.body]),
      view.reviews.length === 0 ? null : element("ul", { class: "lib-dialog-list" }, view.reviews.map((name) => element("li", {}, [name]))),
      element("div", { class: "lib-dialog-acts" }, [
        move,
        view.canRead ? dialogButton(view, "read", TEXT.CONFIRM_READ) : null,
        dialogButton(view, "cancel", TEXT.CONFIRM_CANCEL)
      ])
    ];
    dialog.replaceChildren(...kids.filter((kid) => kid !== null));
    if (!dialog.open) dialog.showModal();
    move.focus();
  }

  return {
    draw: (view, project) => {
      setText(agent, view.agent.text);
      setAttribute(agent, "data-attached", view.agent.attached ? "true" : "false");
      setAttribute(elements.search, "placeholder", TEXT.SEARCH_PLACEHOLDER);
      drawProjects(view.projects, project);
      drawBanner(view.banner);
      blocks.sync(main, mainBlocks(view));
      drawDialog(view.dialog);
    }
  };
}
