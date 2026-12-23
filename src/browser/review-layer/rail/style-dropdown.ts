/*
 * read-when: Changing how the style list is drawn.
 */

import { isHexColour } from "../../../contract/style-rules.ts";
import { maker, setAttribute, setHidden, setText } from "./elements.ts";
import { STYLE_ICON } from "./icons.ts";
import type { DocumentStyleId } from "./installed-styles.ts";
import type { PopoverGroup } from "./popover.ts";
import type { StyleHandlers } from "./rail-types.ts";
import { WORDS } from "./style-panel.ts";
import type { NotePart, PanelRow, PanelView } from "./style-panel.ts";

export interface StyleDropdown {
  readonly node: HTMLElement;
  draw(available: boolean, view: PanelView | null): void;
  open(): boolean;
  isOpen(): boolean;
}

interface Row {
  readonly node: HTMLElement;
  readonly input: HTMLInputElement;
  readonly name: HTMLElement;
  readonly inDocument: HTMLElement;
  readonly strip: HTMLElement;
  swatches: string | null;
}

const NOTHING: PanelView = { status: "", indicator: null, ask: null, askId: null, back: false, rows: [], notes: [] };
const PANEL_ID = "lahe-style-panel";
const WITH_RING: FocusOptions & { readonly focusVisible: boolean } = { focusVisible: true };

export function createStyleDropdown(
  doc: Document,
  shadow: ShadowRoot,
  popovers: PopoverGroup,
  handlers: () => StyleHandlers
): StyleDropdown {
  const make = maker(doc);
  let available = false;
  let view = NOTHING;

  function button(className: string, text: string, press: () => void): HTMLElement {
    const made = make("button", className, text);
    made.setAttribute("type", "button");
    made.addEventListener("click", press);
    return made;
  }

  const node = make("div", "stylewrap");
  node.hidden = true;
  const opener = make("button", "iconbtn stylebtn");
  opener.setAttribute("type", "button");
  opener.setAttribute("aria-label", WORDS.TITLE);
  opener.setAttribute("aria-expanded", "false");
  opener.title = WORDS.TITLE;
  opener.innerHTML = STYLE_ICON;
  const dot = make("span", "stylebtn__dot");
  dot.setAttribute("aria-hidden", "true");
  opener.appendChild(dot);
  const panel = make("div", "stylepanel");
  panel.setAttribute("role", "group");
  panel.setAttribute("aria-label", WORDS.TITLE);
  panel.setAttribute("data-shown", "closed");
  panel.id = PANEL_ID;
  opener.setAttribute("aria-controls", PANEL_ID);
  const head = make("div", "stylepanel__head");
  head.appendChild(make("div", "stylepanel__title", WORDS.TITLE));
  head.appendChild(
    button("endpanel__no", WORDS.CLOSE, () => {
      popover.close("button");
    })
  );
  const line = make("div", "stylepanel__line");
  const status = make("div", "stylepanel__status", "");
  status.setAttribute("aria-live", "polite");
  status.setAttribute("role", "status");
  const actions = make("div", "stylepanel__acts");
  const ask = button("refusal__btn", "", () => {
    if (view.askId) handlers().ask?.(view.askId);
  });
  const back = button("endpanel__no", WORDS.BACK, () => {
    handlers().back?.();
  });
  actions.appendChild(ask);
  actions.appendChild(back);
  line.appendChild(status);
  line.appendChild(actions);
  const list = make("div", "stylepanel__list");
  list.setAttribute("role", "radiogroup");
  list.setAttribute("aria-label", WORDS.TITLE);
  const notes = make("div", "stylepanel__notes");
  panel.appendChild(head);
  panel.appendChild(line);
  panel.appendChild(list);
  panel.appendChild(notes);
  node.appendChild(opener);
  node.appendChild(panel);

  const rows = new Map<DocumentStyleId, Row>();

  function build(id: DocumentStyleId): Row {
    const row = make("label", "stylepanel__row");
    row.setAttribute("data-style-id", id);
    const input = doc.createElement("input");
    input.className = "stylepanel__radio";
    input.type = "radio";
    input.name = "lahe-document-style";
    input.value = id;
    input.addEventListener("change", () => {
      if (input.checked) handlers().pick?.(id);
    });
    const label = make("span", "stylepanel__label");
    const name = make("span", "stylepanel__name", "");
    const inDocument = make("span", "stylepanel__doc", WORDS.IN_DOCUMENT);
    label.appendChild(name);
    label.appendChild(inDocument);
    const strip = make("span", "stylepanel__strip");
    strip.setAttribute("aria-hidden", "true");
    row.appendChild(input);
    row.appendChild(label);
    row.appendChild(strip);
    return { node: row, input, name, inDocument, strip, swatches: null };
  }

  function fill(row: Row, entry: PanelRow): void {
    setText(row.name, entry.name);
    setAttribute(row.node, "title", entry.description);
    setHidden(row.inDocument, !entry.inDocument);
    if (row.input.checked !== entry.checked) row.input.checked = entry.checked;
    const swatches = entry.palette.join(",");
    if (row.swatches === swatches) return;
    row.swatches = swatches;
    row.strip.textContent = "";
    for (const colour of entry.palette.filter(isHexColour)) {
      const swatch = make("span", "stylepanel__swatch");
      swatch.style.backgroundColor = colour;
      row.strip.appendChild(swatch);
    }
  }

  function drawRows(wanted: readonly PanelRow[]): void {
    wanted.forEach((entry, at) => {
      const row = rows.get(entry.id) ?? build(entry.id);
      rows.set(entry.id, row);
      fill(row, entry);
      if (list.children[at] !== row.node) list.insertBefore(row.node, list.children[at] ?? null);
    });
    const kept = new Set(wanted.map((entry) => entry.id));
    for (const [id, row] of rows) {
      if (kept.has(id)) continue;
      row.node.remove();
      rows.delete(id);
    }
  }

  function noteNode(part: NotePart): Node {
    if ("link" in part) {
      const out = make("a", "stylepanel__link", part.text || part.link);
      out.setAttribute("href", part.link);
      out.setAttribute("target", "_blank");
      out.setAttribute("rel", "noopener noreferrer");
      return out;
    }
    if ("kbd" in part) return make("kbd", undefined, part.kbd);
    if ("code" in part) return make("code", undefined, part.code);
    return doc.createTextNode(part.text);
  }

  function drawNotes(wanted: PanelView["notes"]): void {
    if (!setAttribute(notes, "data-key", JSON.stringify(wanted))) return;
    notes.textContent = "";
    for (const parts of wanted) {
      const said = make("div", "stylepanel__note");
      for (const part of parts) said.appendChild(noteNode(part));
      notes.appendChild(said);
    }
  }

  function paint(): void {
    const open = available && popover.isOpen();
    setHidden(node, !available);
    setAttribute(panel, "data-shown", open ? "open" : "closed");
    setAttribute(opener, "aria-expanded", open ? "true" : "false");
    const mark = available ? view.indicator : null;
    setAttribute(opener, "data-indicator", mark ? mark.state : null);
    setAttribute(opener, "title", mark?.text ? WORDS.TITLE + ": " + mark.text : WORDS.TITLE);
    setText(status, view.status);
    setHidden(ask, !view.ask);
    if (view.ask) setText(ask, view.ask);
    setHidden(back, !view.back);
    setHidden(actions, !view.ask && !view.back);
    drawRows(view.rows);
    drawNotes(view.notes);
  }

  const popover = popovers.add({
    doc,
    shadow,
    owner: node,
    button: opener,
    show: () => undefined,
    hide: (by) => {
      const removedWasShown = view.indicator?.state === "removed";
      paint();
      if (removedWasShown) handlers().dismiss?.();
      if (by === "escape") opener.focus(WITH_RING);
      if (by === "button") opener.focus();
    }
  });

  function open(): boolean {
    if (!available) return false;
    if (!popover.open()) return true;
    paint();
    handlers().open?.();
    const radios = [...list.querySelectorAll("input")];
    (radios.find((input) => input.checked) ?? radios[0])?.focus();
    return true;
  }

  opener.addEventListener("click", () => {
    if (popover.isOpen()) popover.close("button");
    else open();
  });

  return {
    node,
    draw: (nextAvailable, next) => {
      available = nextAvailable;
      view = next ?? NOTHING;
      if (!available) popover.close("other");
      paint();
    },
    open,
    isOpen: () => popover.isOpen()
  };
}
