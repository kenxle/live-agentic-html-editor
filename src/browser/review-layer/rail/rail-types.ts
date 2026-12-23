/*
 * read-when: Calling the rail, or adding something a caller may do with it.
 */

import type { Failure, FailureDetail } from "../../../contract/failures.ts";
import type { Item, ItemState } from "../../../contract/record.ts";
import type { StoredReply } from "../../../domain/values.ts";
import type { ActiveFilter, SendKey } from "../storage/preferences.ts";
import type { PanelView } from "./style-panel.ts";
import type { DocumentStyleId } from "./installed-styles.ts";
import type { Scheme } from "../protection/page-scheme.ts";
import type { EndCounts } from "./end-review-words.ts";
import type { CardWait } from "./card-wait.ts";
import type { StorageStatus, TAB, TABS, TabName, ToastGoneReason } from "./rail-names.ts";

export type Unsubscribe = () => void;
export interface CardHandle {
  readonly id: string;
  readonly node: HTMLElement | null;
  readonly body: HTMLElement | null;
  holdsFocus(): boolean;
}
export interface CardMessage extends StoredReply {
  readonly agent: string;
  readonly loud: boolean;
}
export interface CardFacts {
  readonly item: Item;
  readonly state: ItemState | "held";
  readonly pane: TabName;
  readonly badges: readonly Failure[];
  readonly agentMessage: CardMessage | null;
  readonly notice: string | null;
}
export interface ToastSpec {
  readonly key?: string;
  readonly label: string;
  readonly text: string;
  readonly about?: string;
  readonly sticky?: boolean;
  readonly onOpen?: () => void;
  readonly onGone?: (reason: ToastGoneReason) => void;
}
export interface ToastReport {
  readonly count: number;
  readonly more: number;
  readonly toasts: readonly { readonly id: string; readonly key: string }[];
}
export interface RefusalInfo {
  readonly reason?: string | null;
  readonly refusedBy?: string | null;
  readonly tried?: boolean;
}
export interface RailState {
  readonly collapsed: boolean;
  readonly tab: TabName;
  readonly scroll: number;
  readonly focused: string | null;
}
export interface Edges { readonly top: number; readonly right: number; readonly bottom: number; readonly left: number }
export interface RailGeometry {
  readonly railVisible: boolean;
  readonly pillVisible: boolean;
  readonly pillTitle: string;
  readonly pillCount: string;
  readonly pillJewel: string;
  readonly overlap: boolean;
  readonly rail: Edges | null;
  readonly pill: Edges | null;
}
export interface FocusReport {
  readonly isCardInput: boolean;
  readonly cardId: string | null;
  readonly tag: string | null;
  readonly selectionStart: number | null;
  readonly value: string | null;
}
export interface EndOutcome { readonly ok: boolean; readonly message: string; readonly detail?: string | null }
export interface EndAnswer { readonly confirmed: boolean; readonly result: EndOutcome | null }
export interface EndPrompt extends Partial<EndCounts> { readonly run?: () => Promise<EndOutcome> }
export interface StyleHandlers {
  readonly open?: () => unknown;
  readonly pick?: (id: DocumentStyleId) => unknown;
  readonly back?: () => unknown;
  readonly ask?: (id: DocumentStyleId) => unknown;
  readonly dismiss?: () => unknown;
}
export type RailAction = "copy" | "export" | "pdf" | "end" | "takeover" | "hold-release";
export interface Chip extends Omit<Failure, "detail" | "code"> {
  readonly code: string;
  readonly detail: FailureDetail;
  readonly count: number;
}
export interface FailureList {
  add(failure: Failure): Chip | null;
  dismiss(code: string): boolean;
  clear(code?: string | null): boolean;
  isDismissed(code: string): boolean;
  list(): readonly Chip[];
  count(): number;
}

export interface RailCards {
  expectCards(items: readonly Item[]): void;
  upsertCard(item: Item): CardHandle;
  removeCard(id: string): boolean;
  releaseCard(id: string, tab: TabName): boolean;
  batchCards<T>(run: () => T): T;
  setCardState(id: string, state: ItemState): CardHandle | null;
  setCardNotice(id: string, text: string | null): CardHandle | null;
  setAgentMessage(id: string, reply: StoredReply | null): CardHandle | null;
  setCardBadge(id: string, failure: Failure): CardHandle | null;
  clearCardBadge(id: string, code: string): boolean;
  cardBadges(id: string): readonly Failure[];
  attachCardNode(id: string, node: HTMLElement): CardHandle | null;
  prependCardNode(id: string, node: HTMLElement): CardHandle | null;
  attachCardContinuation(id: string, node: HTMLElement): CardHandle | null;
  detachCardNode(id: string, node: HTMLElement): boolean;
  refreshCard(id: string): CardHandle | null;
  setRefusalSource(ask: ((id: string) => Failure | null) | null): void;
  getCard(id: string): CardFacts | null;
  cardNode(id: string): HTMLElement | null;
  cardBody(id: string): HTMLElement | null;
  cardIds(): readonly string[];
  countFor(tab: TabName): number;
  cardWait(id: string): CardWait;
  paneForItem(item: Item): TabName;
  holdsFocus(id: string): boolean;
  focusedCardId(): string | null;
  isCardCollapsed(id: string): boolean;
  setCardCollapsed(id: string, folded: boolean): CardHandle | null;
  setCardsCollapsed(tab: TabName, folded: boolean): readonly string[];
  collapsedCardIds(): readonly string[];
  revealCard(id: string): ActiveFilter;
}
export interface RailEvents {
  onCardActivate(run: (id: string) => void): Unsubscribe;
  onCardCollapse(run: (id: string, folded: boolean, more: boolean) => void): Unsubscribe;
  onCardClose(run: (id: string, action: "done") => void): Unsubscribe;
  onTabSelect(run: (tab: TabName) => void): Unsubscribe;
  onCollapse(run: (collapsed: boolean) => void): Unsubscribe;
  onPresent(run: (presenting: boolean) => void): Unsubscribe;
  onSendKey(run: (key: SendKey) => void): Unsubscribe;
  onAction(name: RailAction, run: () => unknown): Unsubscribe;
  onStylePanel(handlers: StyleHandlers): Unsubscribe;
}
export interface RailFrame {
  readonly TAB: typeof TAB;
  readonly TABS: typeof TABS;
  mount(): { readonly rootId: string; readonly headless?: true };
  unmount(): void;
  isMounted(): boolean;
  ensureStyleSheet(key: string, css: string): HTMLStyleElement | null;
  refreshScheme(): Scheme | null;
  collapse(next?: boolean): boolean;
  isCollapsed(): boolean;
  setPresenting(next?: boolean): boolean;
  isPresenting(): boolean;
  selectTab(tab: TabName | "edits"): TabName;
  currentTab(): TabName;
  tabBody(tab: TabName): HTMLElement | null;
  setTabNewCount(tab: TabName, count: number): number;
  tabNewCount(tab: TabName): number;
  setActiveFilter(filter: ActiveFilter): ActiveFilter;
  focusFirstControl(): boolean;
  focusedControl(): { readonly tag: string; readonly label: string | null; readonly inPane: boolean } | null;
  releaseFocus(): boolean;
  geometry(): RailGeometry;
  activeElementInfo(): FocusReport;
  stylePanelInfo(): unknown;
  railState(): RailState;
  applyRailState(state: Partial<RailState> | null | undefined): unknown;
}
export interface RailMessages {
  readonly failures: FailureList;
  setStatusLine(status: StorageStatus | null): StorageStatus | null;
  getStatusLine(): StorageStatus | null;
  setAgentLiveness(answer: unknown): unknown;
  setLimitNote(text: string | null): string | null;
  showRefusal(info: RefusalInfo): boolean;
  hideRefusal(): boolean;
  markRefusalPending(): boolean;
  nudgeRefusal(): boolean;
  isHeld(): boolean;
  setHeld(held: boolean): boolean;
  showToast(spec: ToastSpec): string | null;
  dismissToast(id: string, reason?: ToastGoneReason): boolean;
  toastInfo(): ToastReport;
  promptEndReview(prompt: EndPrompt): Promise<EndAnswer>;
  setPdfEnabled(enabled: boolean): boolean;
  setStyleAvailable(available: boolean): boolean;
  setStyleView(view: PanelView | null): PanelView | null;
}
export interface Rail extends RailCards, RailEvents, RailFrame, RailMessages {}
