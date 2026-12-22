/*
 * read-when: Changing what one row of the Library looks like.
 */

import { breakAtSlashes, button, element } from "./elements.ts";
import type { Child } from "./elements.ts";
import type { ButtonView, RowView } from "./row-view.ts";
import type { ClickAction } from "./state.ts";
import { PAGES_LABEL, TEXT } from "./wording.ts";

export function rowDrawnFrom(row: RowView): string {
  return row.name.editing === null ? JSON.stringify(row) : "editing";
}

export function waitingMark(text: string): HTMLElement {
  return element("span", { class: "lib-waiting" }, [element("span", { class: "lib-dot", "aria-hidden": "true" }), text]);
}

function actionButton(row: RowView, action: ClickAction, label: string, state: ButtonView, primary: boolean): HTMLButtonElement {
  return button(label, {
    "data-act": action,
    "data-review": row.id,
    "data-key": row.id + ":" + action,
    "data-primary": primary ? "true" : null,
    "aria-busy": state.busy ? "true" : null,
    title: state.reason,
    disabled: !state.enabled
  });
}

function nameLine(row: RowView): HTMLElement {
  const { name } = row;
  const label = TEXT.RENAME + ": ";
  if (name.editing !== null) {
    return element("p", { class: "lib-name lib-rename" }, [
      element("input", {
        type: "text",
        class: "lib-rename-input",
        "data-rename": row.id,
        "data-key": row.id + ":rename-input",
        "data-current": name.text,
        "data-original": name.original,
        value: name.editing.typed,
        maxlength: "80",
        "aria-label": label + name.original,
        placeholder: name.original
      })
    ]);
  }
  return element("p", { class: "lib-name-line" }, [
    element(
      "button",
      {
        type: "button",
        class: "lib-name",
        "data-act": "rename",
        "data-review": row.id,
        "data-key": row.id + ":rename",
        "aria-label": label + name.text,
        title: TEXT.RENAME
      },
      [name.text]
    )
  ]);
}

function facts(row: RowView): HTMLElement {
  const span = (text: string | null): Child => (text === null ? null : element("span", {}, [text]));
  return element("div", { class: "lib-facts" }, [
    span(row.lastText),
    span(row.sessionText),
    row.waitingText === null ? null : waitingMark(row.waitingText),
    span(row.commentsText),
    span(row.asOfText),
    ...row.badges.map((badge) => element("span", { class: "lib-badge", "data-badge": badge.kind }, [badge.text])),
    span(row.foldedText)
  ]);
}

function pageList(row: RowView): readonly Child[] {
  const toggle = row.pagesToggle;
  if (toggle === null) return [];
  const opener = element("p", { class: "lib-line" }, [
    button(toggle.text, {
      "data-act": "pages",
      "data-review": row.id,
      "data-key": row.id + ":pages",
      "data-quiet": "true",
      "data-disclosure": "true",
      "aria-expanded": toggle.expanded ? "true" : "false"
    })
  ]);
  if (row.pages.length === 0) return [opener];
  const items = row.pages.map((page) =>
    element("li", {}, [
      element("span", {}, [page.title]),
      page.title === page.path ? null : element("span", { class: "lib-path" }, [page.path])
    ])
  );
  return [opener, element("ul", { class: "lib-pages", "aria-label": PAGES_LABEL }, items)];
}

function handoffButton(row: RowView): HTMLButtonElement {
  return button(TEXT.COPY_HANDOFF, { "data-act": "handoff", "data-review": row.id, "data-key": row.id + ":handoff", "data-quiet": "true" });
}

function noteLine(row: RowView): Child {
  const { note } = row;
  if (note === null) return null;
  return element("p", { class: "lib-note", "data-tone": note.tone, "data-busy": note.busy ? "true" : "false" }, [
    element("span", { class: "lib-mark", "aria-hidden": "true" }),
    element("span", { class: "lib-note-text" }, [note.text]),
    note.copyHandoff ? handoffButton(row) : null
  ]);
}

function mainColumn(row: RowView): HTMLElement {
  const address = row.address;
  return element("div", { class: "lib-row-main" }, [
    nameLine(row),
    row.name.renamed ? element("p", { class: "lib-original" }, [row.name.original]) : null,
    row.path === "" ? null : element("p", { class: "lib-where", title: row.pathTitle === "" ? null : row.pathTitle }, breakAtSlashes(row.path)),
    address === null
      ? null
      : element("p", { class: "lib-address" }, [
          element(
            "a",
            { href: address.href, target: "_blank", rel: "noopener noreferrer", "data-act-link": "address", "data-review": row.id },
            [address.text]
          )
        ]),
    facts(row),
    ...pageList(row),
    ...row.notices.map((notice) => element("p", { class: "lib-line", "data-tone": notice.tone }, [notice.text])),
    noteLine(row),
    row.offerHandoff ? element("p", { class: "lib-line" }, [handoffButton(row)]) : null
  ]);
}

function starButton(row: RowView): HTMLButtonElement {
  const label = row.star.on ? TEXT.UNSTAR : TEXT.STAR;
  return element(
    "button",
    {
      type: "button",
      class: "lib-star",
      "data-act": "star",
      "data-review": row.id,
      "data-key": row.id + ":star",
      "aria-pressed": row.star.on ? "true" : "false",
      "aria-label": label,
      title: label,
      "aria-busy": row.star.pending ? "true" : null,
      disabled: row.star.pending
    },
    [row.star.on ? "\u2605" : "\u2606"]
  );
}

function actions(row: RowView): HTMLElement {
  const { open, pickup, launch, handTo } = row.buttons;
  const kids: Child[] = [actionButton(row, "open", TEXT.OPEN, open, true)];
  if (handTo !== null) {
    const menuId = "lib-menu-" + row.id;
    kids.push(
      element("div", { class: "lib-menu" }, [
        button(TEXT.HAND_TO, {
          "data-act": "menu",
          "data-review": row.id,
          "data-key": row.id + ":menu",
          "aria-haspopup": "true",
          "aria-expanded": handTo.expanded ? "true" : "false",
          "aria-controls": handTo.expanded ? menuId : null,
          "aria-busy": handTo.busy ? "true" : null,
          title: handTo.reason,
          disabled: !handTo.enabled
        }),
        handTo.expanded
          ? element("div", { class: "lib-menu-list", id: menuId, role: "group", "aria-label": TEXT.HAND_TO }, [
              actionButton(row, "pickup", TEXT.PICKUP, pickup, false),
              actionButton(row, "launch", TEXT.LAUNCH, launch, false)
            ])
          : null
      ])
    );
  }
  return element("div", { class: "lib-acts" }, kids);
}

function handoffPanel(row: RowView): Child {
  const { panel } = row;
  if (panel === null) return null;
  const message = panel.message;
  return element("div", { class: "lib-panel", role: "region", "aria-label": TEXT.COPY_HANDOFF }, [
    element("p", {}, [panel.intro]),
    message === null ? null : element("pre", {}, [message]),
    element("div", { class: "lib-panel-acts" }, [
      message === null ? null : button(TEXT.COPY, { "data-act": "copy", "data-review": row.id, "data-key": row.id + ":copy", "data-primary": "true" }),
      button(TEXT.CLOSE, { "data-act": "close-panel", "data-review": row.id, "data-key": row.id + ":close" }),
      panel.copyStatus === null ? null : element("span", { class: "lib-copy-status", role: "status" }, [panel.copyStatus])
    ])
  ]);
}

export function drawRow(row: RowView): HTMLLIElement {
  return element("li", { "data-review": row.id }, [
    element("div", { class: "lib-row" }, [starButton(row), mainColumn(row), actions(row), handoffPanel(row)])
  ]);
}
