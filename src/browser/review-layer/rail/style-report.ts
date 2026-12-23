/*
 * read-when: A browser spec needs to know something about the style list.
 */

import { SCHEME_ATTR } from "../protection/surface-names.ts";
import type { RailParts } from "./rail-frame.ts";
import { find, styleOf } from "./rail-report.ts";
import type { PanelView } from "./style-panel.ts";

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly right: number;
  readonly bottom: number;
}

function rectOf(node: HTMLElement): Rect | null {
  if (node.hidden) return null;
  const { x, y, width, height, right, bottom } = node.getBoundingClientRect();
  return width || height ? { x, y, width, height, right, bottom } : null;
}

function offerReading(button: HTMLElement): { readonly shown: boolean; readonly label: string; readonly rect: Rect | null } {
  const rect = rectOf(button);
  return { shown: rect !== null, label: button.textContent, rect };
}

export function stylePanelReading(parts: RailParts | null, available: boolean, view: PanelView | null): unknown {
  if (!parts) return { present: false, available, mode: "closed" };
  const wrap = parts.styles.node;
  const active = parts.shadow.activeElement;
  const opener = find(wrap, ".stylebtn");
  const dot = find(wrap, ".stylebtn__dot");
  const close = find(wrap, ".stylepanel__head .endpanel__no");
  const status = find(wrap, ".stylepanel__status");
  const list = find(wrap, ".stylepanel__list");
  const rows = [...list.querySelectorAll<HTMLElement>(".stylepanel__row")].map((row) => {
    const radio = row.querySelector("input");
    const name = find(row, ".stylepanel__name");
    return {
      id: row.getAttribute("data-style-id"),
      name: name.textContent,
      inDocument: !find(row, ".stylepanel__doc").hidden,
      checked: radio?.checked === true,
      focused: radio !== null && active === radio,
      palette: [...row.querySelectorAll<HTMLElement>(".stylepanel__swatch")].map((swatch) => swatch.style.backgroundColor),
      rect: rectOf(row),
      nameRect: rectOf(name)
    };
  });
  const open = available && parts.styles.isOpen();
  const { outlineStyle, outlineWidth, outlineColor } = styleOf(opener);
  return {
    present: true,
    button: {
      shown: !wrap.hidden && rectOf(opener) !== null,
      rect: rectOf(opener),
      label: opener.getAttribute("aria-label"),
      title: opener.title,
      expanded: opener.getAttribute("aria-expanded"),
      controls: opener.getAttribute("aria-controls"),
      focused: active === opener,
      outline: { style: outlineStyle, width: outlineWidth, color: outlineColor },
      indicator: available ? (view?.indicator?.state ?? null) : null,
      dot: { shown: styleOf(dot).display !== "none", colour: styleOf(dot).backgroundColor, rect: rectOf(dot) }
    },
    menuItemActions: [...parts.menu.node.querySelectorAll(".menuitem")].map((item) => item.getAttribute("data-action")),
    available,
    mode: open ? "open" : "closed",
    open,
    status: status.textContent,
    statusLive: status.getAttribute("aria-live"),
    ask: offerReading(find(wrap, ".stylepanel__acts .refusal__btn")),
    back: offerReading(find(wrap, ".stylepanel__acts .endpanel__no")),
    close: { rect: rectOf(close), focused: active === close },
    rows,
    notes: [...find(wrap, ".stylepanel__notes").children].map((line) => line.textContent),
    focusedId: rows.find((row) => row.focused)?.id ?? null,
    buttonFocused: active === opener,
    menuOpen: parts.menu.isOpen(),
    rect: rectOf(find(wrap, ".stylepanel")),
    statusRect: rectOf(status),
    listRect: rectOf(list),
    listScrolls: list.scrollHeight > list.clientHeight + 1,
    lateRect: rectOf(parts.banner.node),
    scheme: parts.host.getAttribute(SCHEME_ATTR)
  };
}
