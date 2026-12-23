/*
 * read-when: A control of the rail does the wrong thing when it is pressed.
 */

import type { SendKey } from "../../../domain/gestures.ts";
import type { ActiveFilter, PillSpot } from "../storage/preferences.ts";
import type { ChipRows } from "./chip-rows.ts";
import type { CopyResult } from "./clipboard.ts";
import { createEmptyPane } from "./empty-pane.ts";
import { createEndPanel } from "./end-panel.ts";
import { createHeadMenu } from "./head-menu.ts";
import type { MenuChoice } from "./head-menu.ts";
import { createHoldButton } from "./hold-button.ts";
import { createPaneHead } from "./pane-head.ts";
import type { PaneHead } from "./pane-head.ts";
import { createPdfTray } from "./pdf-tray.ts";
import { createPill } from "./pill.ts";
import type { PopoverGroup } from "./popover.ts";
import type { RailPieces } from "./rail-frame.ts";
import { createRailGrip } from "./rail-grip.ts";
import type { WidthPort } from "./rail-grip.ts";
import { TAB } from "./rail-names.ts";
import type { TabName } from "./rail-names.ts";
import type { RailAction, StyleHandlers } from "./rail-types.ts";
import { createRefusalPanel } from "./refusal-panel.ts";
import { createShortcutsPanel } from "./shortcuts-panel.ts";
import { createStatusDot } from "./status-dot.ts";
import { createStyleDropdown } from "./style-dropdown.ts";
import { createTabStrip } from "./tab-strip.ts";
import { createToastColumn } from "./toast-screen.ts";
import type { ToastStack } from "./toast-stack.ts";
import { createWaitBanner } from "./wait-banner.ts";

export interface PieceActions {
  readonly act: (action: RailAction) => unknown;
  readonly choose: (choice: MenuChoice) => void;
  readonly open: () => void;
  readonly copyFromDot: () => Promise<CopyResult> | null;
  readonly copyHandoff: () => void;
  readonly dismissRefusal: () => void;
  readonly endShown: (open: boolean) => void;
  readonly filter: (pick: ActiveFilter) => void;
  readonly flipHold: () => void;
  readonly movePill: (spot: PillSpot) => void;
  readonly search: (tab: TabName, typed: string) => void;
  readonly select: (tab: TabName) => void;
  readonly sendKey: { read(): SendKey; choose(key: SendKey): void };
  readonly styles: () => StyleHandlers;
  readonly width: WidthPort;
}

export function createPieces(
  doc: Document,
  shadow: ShadowRoot,
  rail: HTMLElement,
  kept: { readonly popovers: PopoverGroup; readonly toasts: ToastStack; readonly chips: ChipRows },
  on: PieceActions
): RailPieces {
  const { popovers } = kept;
  const menu = createHeadMenu(doc, shadow, popovers, on.choose);
  const menuButton = menu.node.querySelector("button");
  if (!menuButton) throw new Error("the head's menu has no button");
  const head = (tab: TabName): PaneHead =>
    createPaneHead(doc, shadow, popovers, tab, {
      search: (typed) => {
        on.search(tab, typed);
      },
      filter: on.filter
    });
  return {
    menu,
    chips: kept.chips,
    grip: createRailGrip(doc, shadow, rail, on.width),
    dot: createStatusDot(doc, on.copyFromDot),
    styles: createStyleDropdown(doc, shadow, popovers, on.styles),
    pdf: createPdfTray(doc, shadow, popovers, () => on.act("pdf")),
    shortcuts: createShortcutsPanel(doc, shadow, popovers, menuButton, on.sendKey),
    banner: createWaitBanner(doc, on.copyHandoff),
    tabs: createTabStrip(doc, on.select),
    heads: { [TAB.ACTIVE]: head(TAB.ACTIVE), [TAB.DONE]: head(TAB.DONE) },
    empty: createEmptyPane(doc),
    refusal: createRefusalPanel(doc, { takeover: () => on.act("takeover"), dismiss: on.dismissRefusal }),
    hold: createHoldButton(doc, on.flipHold),
    end: createEndPanel(doc, on.endShown),
    pill: createPill(doc, {
      open: on.open,
      moved: on.movePill
    }),
    toasts: createToastColumn(doc, kept.toasts)
  };
}
