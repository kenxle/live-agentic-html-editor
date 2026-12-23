/*
 * read-when: A browser spec needs to know something about the rail.
 */

import { boxOf } from "./elements.ts";
import type { Box } from "./elements.ts";
import type { RailParts } from "./rail-frame.ts";
import { CARD_LATE_ATTR, TOAST_MAX } from "./rail-names.ts";
import type { Edges, RailGeometry, ToastReport } from "./rail-types.ts";
import type { ToastStack } from "./toast-stack.ts";

const ABSENT = { present: false } as const;

export interface ReportSources {
  parts(): RailParts | null;
  cardNode(id: string): HTMLElement | null;
  chipCodes(): readonly string[];
}
export type RailReport = Readonly<
  Record<
    | "statusLineInfo"
    | "waitBannerInfo"
    | "pillWaitInfo"
    | "holdInfo"
    | "statusRowCount"
    | "gripInfo"
    | "chipControls"
    | "menuInfo"
    | "pdfInfo"
    | "endInfo"
    | "refusalButtonInfo"
    | "refusalWordsInfo"
    | "refusalNudged"
    | "refusalShown"
    | "renderNoteInfo",
    () => unknown
  >
> & {
  readonly cardWaitInfo: (id: string) => unknown;
  readonly cardStateInfo: (id: string) => unknown;
};

export function find(within: ParentNode, selector: string): HTMLElement {
  const found = within.querySelector<HTMLElement>(selector);
  if (!found) throw new Error("the rail holds no " + selector);
  return found;
}

export function styleOf(node: Element): CSSStyleDeclaration {
  return getComputedStyle(node);
}

function isShown(node: Element): boolean {
  return styleOf(node).display !== "none";
}

function edges(node: HTMLElement): Edges | null {
  if (node.hidden) return null;
  const { top, right, bottom, left } = node.getBoundingClientRect();
  return { top, right, bottom, left };
}

function disabled(button: HTMLElement): boolean {
  return button.hasAttribute("disabled");
}

function words(node: Element): string {
  return node.textContent.trim();
}

interface DetailsReading {
  readonly open: boolean;
  readonly text: string;
  readonly rect: Box;
}

function detailsReading(within: Element): DetailsReading | null {
  const block = within.querySelector("details");
  if (!block || block.hidden) return null;
  return {
    open: block.open,
    text: [...block.children].slice(1).map((line) => line.textContent).join("\n"),
    rect: boxOf(find(block, "summary"))
  };
}

function itemReading(node: HTMLElement): { readonly action: string | null; readonly label: string; readonly rect: Box } {
  return { action: node.getAttribute("data-action"), label: words(node), rect: boxOf(node) };
}

export function geometryOf(parts: RailParts | null): RailGeometry {
  if (!parts) {
    return { railVisible: false, pillVisible: false, pillTitle: "", pillCount: "", pillJewel: "", overlap: false, rail: null, pill: null };
  }
  const rail = edges(parts.rail);
  const node = parts.pill.node;
  const pill = edges(node);
  const count = find(node, ".pill__count");
  const jewel = find(node, ".pill__jewel");
  const overlap =
    rail !== null && pill !== null && rail.left < pill.right && pill.left < rail.right && rail.top < pill.bottom && pill.top < rail.bottom;
  return {
    railVisible: rail !== null,
    pillVisible: pill !== null,
    pillTitle: node.title,
    pillCount: count.hidden ? "" : count.textContent,
    pillJewel: node.hidden || jewel.hidden ? "" : jewel.textContent,
    overlap,
    rail,
    pill
  };
}

export function toastReading(toasts: ToastStack, parts: RailParts | null): ToastReport {
  return {
    ...toasts.report(),
    toasts: toasts.list().map((toast, at) => {
      const { id, key, label, text, about, sticky, paused, armed } = toast;
      const boxes = parts?.toasts.boxes(id) ?? { rect: null, closeRect: null };
      return { id, key, label, text, about: about ?? "", sticky: sticky === true, paused, armed, visible: at < TOAST_MAX, ...boxes };
    })
  };
}

export function createRailReport(sources: ReportSources): RailReport {
  const drawn = (read: (parts: RailParts) => unknown, otherwise: unknown = ABSENT) => {
    return (): unknown => {
      const parts = sources.parts();
      return parts ? read(parts) : otherwise;
    };
  };
  const refused = (parts: RailParts): boolean => parts.refusal.node.getAttribute("data-shown") === "true";

  return {
    statusLineInfo: drawn((parts) => {
      const status = find(parts.dot.row, ".status");
      const mark = styleOf(find(parts.dot.node, ".mark"));
      return {
        present: true,
        status: status.getAttribute("data-status") ?? "",
        agentState: status.getAttribute("data-agent") ?? "",
        loud: status.getAttribute("data-loud") === "true",
        text: find(status, ".status__text").textContent,
        title: status.title,
        display: mark.display,
        visible: mark.display !== "none",
        weight: styleOf(status).fontWeight,
        dotColor: mark.backgroundColor,
        dotTip: parts.dot.node.getAttribute("data-lahe-tip") ?? "",
        dotCopies: parts.dot.node.getAttribute("data-lahe-copy") === "true",
        dotRect: boxOf(parts.dot.node)
      };
    }),
    waitBannerInfo: drawn((parts) => {
      const banner = parts.banner.node;
      const check = find(banner, ".late__check");
      const button = find(banner, ".late__btn");
      const box = banner.getBoundingClientRect();
      return {
        present: true,
        visible: isShown(banner),
        text: find(banner, ".late__title").textContent,
        check: check.textContent,
        checkElements: check.children.length,
        buttonText: button.textContent,
        note: find(banner, ".late__note").textContent,
        background: styleOf(banner).backgroundColor,
        messageVisible: find(banner, ".late__message").getAttribute("data-shown") === "true",
        button: boxOf(button),
        railBox: boxOf(parts.rail),
        topInRail: box.top - parts.rail.getBoundingClientRect().top,
        aboveTabs: box.bottom <= parts.tabs.node.getBoundingClientRect().top + 0.5
      };
    }),
    pillWaitInfo: drawn((parts) => {
      const pill = parts.pill.node;
      const wait = find(pill, ".pill__wait");
      return {
        present: true,
        visible: isShown(pill),
        late: pill.getAttribute("data-lahe-late") === "true",
        held: pill.getAttribute("data-lahe-held") === "true",
        waitText: wait.textContent,
        waitVisible: isShown(wait),
        border: styleOf(pill).borderTopColor,
        title: pill.title,
        box: boxOf(pill)
      };
    }),
    holdInfo: drawn((parts) => {
      const button = find(parts.hold.node, ".holdbtn");
      const count = find(parts.hold.node, ".holdcount");
      return {
        present: true,
        visible: isShown(button),
        pressed: button.getAttribute("aria-pressed") === "true",
        label: button.getAttribute("aria-label") ?? "",
        countText: count.textContent,
        countLive: count.getAttribute("aria-live") ?? ""
      };
    }),
    statusRowCount: drawn((parts) => find(parts.rail, ".foot").querySelectorAll('[role="status"]').length, 0),
    gripInfo: drawn(
      (parts) => {
        const grip = parts.grip.node;
        const value = (name: string): number => Number(grip.getAttribute("aria-value" + name));
        return {
          present: true,
          dragging: grip.hasAttribute("data-lahe-dragging"),
          label: grip.getAttribute("aria-label"),
          role: grip.getAttribute("role"),
          orientation: grip.getAttribute("aria-orientation"),
          valueNow: value("now"),
          valueMin: value("min"),
          valueMax: value("max"),
          focused: parts.shadow.activeElement === grip,
          rect: boxOf(grip)
        };
      },
      { present: false, dragging: false, rect: null }
    ),
    chipControls: drawn((parts) => {
      const codes = sources.chipCodes();
      return [...parts.chips.node.children].map((row, at) => ({
        code: codes[at] ?? null,
        buttons: [...row.querySelectorAll("button:not(.chip__x)")].map((button) => button.textContent),
        shown: [...row.querySelectorAll(".chip__text > span")]
          .filter((line) => line.checkVisibility())
          .map((line) => line.textContent)
          .join("\n"),
        details: detailsReading(row)
      }));
    }, []),
    menuInfo: drawn(
      (parts) => {
        const button = find(parts.menu.node, "button");
        const items = [...parts.menu.node.querySelectorAll<HTMLElement>(".menuitem")].filter((item) => !item.hidden);
        const box = button.getBoundingClientRect();
        return {
          present: true,
          label: button.getAttribute("aria-label"),
          title: button.title,
          expanded: button.getAttribute("aria-expanded"),
          open: parts.menu.isOpen(),
          buttonFocused: parts.shadow.activeElement === button,
          focusedIndex: items.findIndex((item) => item === parts.shadow.activeElement),
          rect: { ...boxOf(button), right: box.right },
          collapseRect: boxOf(find(parts.rail, ".head > button:last-child")),
          items: items.map(itemReading)
        };
      },
      { present: false, open: false, items: [] }
    ),
    pdfInfo: drawn((parts) => {
      const button = find(parts.pdf.node, "button");
      const tray = find(parts.pdf.node, ".menu");
      return {
        present: true,
        label: button.getAttribute("aria-label"),
        title: button.title,
        disabled: disabled(button),
        expanded: button.getAttribute("aria-expanded"),
        open: !tray.hidden,
        rect: boxOf(button),
        items: tray.hidden ? [] : [...tray.querySelectorAll<HTMLElement>(".menuitem")].map(itemReading)
      };
    }),
    endInfo: drawn((parts) => {
      const panel = parts.end.node;
      const door = find(parts.rail, ".endbtn");
      const place = (node: Element): Box & { readonly right: number; readonly bottom: number } => {
        const { right, bottom } = node.getBoundingClientRect();
        return { ...boxOf(node), right, bottom };
      };
      const buttonReading = (selector: string): unknown => {
        const button = find(panel, selector);
        return { label: words(button), disabled: disabled(button), hidden: button.hidden, rect: boxOf(button) };
      };
      return {
        present: true,
        label: door.getAttribute("aria-label"),
        title: door.title,
        text: words(door),
        icon: door.querySelector("svg") !== null,
        inMenu: parts.menu.node.querySelector(".menuitem[data-action='end']") !== null,
        rect: place(door),
        columnRect: place(find(parts.rail, ".footmain")),
        running: parts.end.isRunning(),
        panel: {
          open: panel.getAttribute("data-shown") === "true",
          title: find(panel, ".endpanel__title").textContent,
          what: find(panel, ".endpanel__what").textContent,
          kept: find(panel, ".endpanel__kept").textContent,
          details: detailsReading(panel),
          rect: boxOf(panel),
          confirm: buttonReading(".endpanel__go"),
          cancel: buttonReading(".endpanel__no")
        }
      };
    }),
    refusalButtonInfo: drawn((parts) => {
      const button = find(parts.refusal.node, ".refusal__btn");
      const rect = boxOf(button);
      return {
        present: true,
        label: button.textContent,
        disabled: disabled(button),
        visible: refused(parts) && rect.width > 0 && rect.height > 0,
        rect
      };
    }),
    refusalWordsInfo: drawn((parts) => {
      if (!refused(parts)) return null;
      const reason = find(parts.refusal.node, ".refusal__reason");
      return {
        title: find(parts.refusal.node, ".refusal__title > span").textContent,
        reason: reason.hidden ? "" : reason.textContent,
        details: detailsReading(parts.refusal.node)
      };
    }, null),
    refusalNudged: drawn((parts) => parts.refusal.node.getAttribute("data-nudge") === "true", false),
    refusalShown: drawn(refused, false),
    renderNoteInfo: drawn((parts) => {
      const note = find(parts.rail, ".render-note");
      const { width, height } = boxOf(note);
      return { present: true, text: note.textContent, visible: !note.hidden && width > 0 && height > 0 };
    }),
    cardWaitInfo: (id) => {
      const card = sources.cardNode(id);
      if (!card) return ABSENT;
      const wait = find(card, ".card__wait");
      return {
        present: true,
        late: card.getAttribute(CARD_LATE_ATTR) === "true",
        background: styleOf(card).backgroundColor,
        border: styleOf(card).borderTopColor,
        waitText: wait.textContent,
        waitVisible: isShown(wait)
      };
    },
    cardStateInfo: (id) => {
      const card = sources.cardNode(id);
      const active = sources.parts()?.shadow.activeElement;
      if (!card) return ABSENT;
      const chip = find(card, ".card__state");
      const menu = find(card, ".statemenu");
      const items = menu.hidden ? [] : [...menu.querySelectorAll<HTMLElement>(".menuitem")];
      return {
        present: true,
        label: words(chip),
        state: chip.getAttribute("data-state"),
        closedBy: chip.getAttribute("data-lahe-closed-by"),
        closeable: chip.getAttribute("role") === "button",
        role: chip.getAttribute("role"),
        tip: find(card, ".statewrap").getAttribute("data-lahe-tip"),
        expanded: chip.getAttribute("aria-expanded"),
        focused: active === chip,
        open: !menu.hidden,
        chipRect: boxOf(chip),
        items: items.map((item) => ({ ...itemReading(item), focused: active === item }))
      };
    }
  };
}
