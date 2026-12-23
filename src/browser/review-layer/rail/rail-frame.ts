/*
 * read-when: Adding a piece to the rail, or changing where one stands.
 */

import { markChrome } from "../../../contract/markers.ts";
import { SCHEME_ATTR } from "../protection/surface-names.ts";
import { fenceTypingKeys } from "../protection/typing-fence.ts";
import type { Scheme } from "../protection/page-scheme.ts";
import type { ChipRows } from "./chip-rows.ts";
import { maker } from "./elements.ts";
import type { EmptyPane } from "./empty-pane.ts";
import type { EndPanel } from "./end-panel.ts";
import { END_REVIEW } from "./end-review-words.ts";
import type { HeadMenu } from "./head-menu.ts";
import type { HoldButton } from "./hold-button.ts";
import { EXIT_ICON } from "./icons.ts";
import type { PaneHead } from "./pane-head.ts";
import type { PdfTray } from "./pdf-tray.ts";
import type { Pill } from "./pill.ts";
import type { RailGrip } from "./rail-grip.ts";
import { TAB, TABS } from "./rail-names.ts";
import type { TabName } from "./rail-names.ts";
import { RAIL_CSS } from "./rail-theme.ts";
import type { RefusalPanel } from "./refusal-panel.ts";
import { createRenderNote } from "./render-note.ts";
import { SEND_TIP_CSS } from "./send-button.ts";
import type { ShortcutsPanel } from "./shortcuts-panel.ts";
import type { StatusDot } from "./status-dot.ts";
import type { StyleDropdown } from "./style-dropdown.ts";
import type { TabStrip } from "./tab-strip.ts";
import type { ToastColumn } from "./toast-screen.ts";
import type { WaitBanner } from "./wait-banner.ts";

export interface RailPieces {
  readonly grip: RailGrip;
  readonly dot: StatusDot;
  readonly styles: StyleDropdown;
  readonly pdf: PdfTray;
  readonly menu: HeadMenu;
  readonly shortcuts: ShortcutsPanel;
  readonly banner: WaitBanner;
  readonly tabs: TabStrip;
  readonly heads: Readonly<Record<TabName, PaneHead>>;
  readonly empty: EmptyPane;
  readonly chips: ChipRows;
  readonly refusal: RefusalPanel;
  readonly hold: HoldButton;
  readonly end: EndPanel;
  readonly pill: Pill;
  readonly toasts: ToastColumn;
}
export interface RailParts extends RailPieces {
  readonly host: HTMLElement;
  readonly shadow: ShadowRoot;
  readonly rail: HTMLElement;
  readonly panes: Readonly<Record<TabName, HTMLElement>>;
  readonly limit: HTMLElement;
}
export interface FrameOptions {
  readonly into: ShadowRoot | HTMLElement;
  readonly scheme: Scheme;
  readonly collapse: () => void;
  readonly end: () => void;
  readonly pieces: (shadow: ShadowRoot, rail: HTMLElement) => RailPieces;
}

const COLLAPSE = "Collapse the chat bar";

export function buildFrame(doc: Document, options: FrameOptions): RailParts {
  const make = maker(doc);
  const host = markChrome(make("div"));
  host.setAttribute(SCHEME_ATTR, options.scheme);
  const shadow = host.attachShadow({ mode: "closed" });
  fenceTypingKeys(shadow);
  const style = make("style", undefined, RAIL_CSS + SEND_TIP_CSS);
  const rail = make("aside", "rail");
  rail.setAttribute("aria-label", "Review");
  const pieces = options.pieces(shadow, rail);

  const head = make("div", "head");
  const collapse = make("button", "iconbtn", "→");
  collapse.setAttribute("aria-label", COLLAPSE);
  collapse.title = COLLAPSE;
  collapse.addEventListener("click", options.collapse);
  head.append(
    pieces.dot.node,
    make("span", "title", "Lahe"),
    make("span", "spacer"),
    pieces.styles.node,
    pieces.pdf.node,
    pieces.menu.node,
    pieces.shortcuts.node,
    collapse
  );

  const paneOf = (tab: TabName): HTMLElement => {
    const pane = make("div", "pane");
    pane.setAttribute("data-pane", tab);
    pane.setAttribute("role", "tabpanel");
    const empty = tab === TAB.ACTIVE ? pieces.empty.node : make("div", "empty", "Nothing done yet.");
    pane.append(pieces.heads[tab].node, empty, ...pieces.heads[tab].notes);
    return pane;
  };
  const panes = { [TAB.ACTIVE]: paneOf(TAB.ACTIVE), [TAB.DONE]: paneOf(TAB.DONE) };
  const paneRow = make("div", "panes");
  paneRow.append(...TABS.map((tab) => panes[tab]));

  const limit = make("div", "limit");
  const main = make("div", "footmain");
  main.append(pieces.chips.node, pieces.refusal.node, pieces.dot.row, pieces.hold.node, limit, pieces.end.node);
  const end = make("button", "endbtn");
  end.setAttribute("type", "button");
  end.setAttribute("aria-label", END_REVIEW.LABEL);
  end.title = END_REVIEW.LABEL;
  end.innerHTML = EXIT_ICON;
  end.addEventListener("click", options.end);
  const foot = make("div", "foot");
  foot.append(main, end);

  rail.append(pieces.grip.node, head, createRenderNote(doc), pieces.banner.node, pieces.tabs.node, paneRow, foot);
  shadow.append(style, rail, pieces.pill.node, pieces.toasts.node);
  options.into.appendChild(host);
  return { ...pieces, host, shadow, rail, panes, limit };
}

export function ensureSheet(shadow: ShadowRoot, key: string, css: string): HTMLStyleElement {
  const attribute = "data-lahe-sheet";
  const found = shadow.querySelector<HTMLStyleElement>("style[" + attribute + "='" + key + "']");
  if (found) return found;
  const sheet = markChrome(shadow.ownerDocument.createElement("style"));
  sheet.setAttribute(attribute, key);
  sheet.textContent = css;
  shadow.appendChild(sheet);
  return sheet;
}
