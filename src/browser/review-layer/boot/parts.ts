/*
 * read-when: A part of Lahe has to reach another one, or is reached before it is made.
 */

import type { PageView } from "../../../domain/page-identity.ts";
import type { Editing } from "../editing/editing-types.ts";
import type { CardsByName } from "../rail/cards-by-name.ts";
import type { ConflictToasts } from "../rail/conflict-toast.ts";
import type { BuiltRail } from "../rail/rail-options.ts";
import type { RailState } from "../rail/rail-types.ts";
import type { StyleDesk } from "../rail/style-desk.ts";
import type { StyleSwitch } from "../rail/style-switch.ts";
import type { ActiveTab } from "../rail/tabs/active.ts";
import type { DoneTab } from "../rail/tabs/done-types.ts";
import type { EditsTab } from "../rail/tabs/edits.ts";
import type { Zoom } from "../rail/zoom.ts";
import type { AfterSave } from "../review/after-save.ts";
import type { Choices } from "../review/choices.ts";
import type { Comments } from "../review/comments.ts";
import type { Exporter } from "../review/export.ts";
import type { RecordBook } from "../review/record-book.ts";
import type { OwedScan } from "../review/reload/owed-scan.ts";
import type { Sync } from "../review/sync/sync-types.ts";
import type { PageStore } from "../storage/page-store.ts";
import type { Store } from "../storage/store.ts";
import type { Access } from "./access.ts";
import type { Injector } from "./inject.ts";
import type { Loading } from "./loading.ts";
import type { ReaderActivity } from "./reader-activity.ts";
import type { BootConfig } from "./script-config.ts";
import type { SettledPage } from "./settled-page.ts";
import type { SurfaceKeeper } from "./surface-keeper.ts";
import type { ThisPage } from "./this-page.ts";

export type PageWindow = Window & typeof globalThis;

export interface BootCounters {
  merges: number;
  revertChecks: number;
  revertReopens: number;
  changesPainted: number;
  adopted: number;
  othersShown: number;
}

export interface Ground {
  readonly doc: Document;
  readonly win: PageWindow;
  readonly config: BootConfig;
  readonly reviewId: string;
}

export interface Parts extends Ground {
  readonly thisPage: ThisPage;
  readonly store: Store;
  readonly pageStore: PageStore;
  readonly book: RecordBook;
  readonly rail: BuiltRail;
  readonly comments: Comments;
  readonly activity: ReaderActivity;
  readonly access: Access;
  readonly loading: Loading;
  readonly cardsByName: CardsByName;
  readonly tab: ActiveTab;
  readonly done: DoneTab;
  readonly editsTab: EditsTab;
  readonly sync: Sync;
  readonly exporter: Exporter;
  readonly owedScan: OwedScan;
  readonly editing: Editing;
  readonly zoom: Zoom;
  readonly railState: () => RailState;
  readonly after: AfterSave;
  readonly styleSwitch: StyleSwitch;
  readonly styleDesk: StyleDesk;
  readonly conflictToasts: ConflictToasts;
  readonly choices: Choices<Element>;
  readonly keeper: SurfaceKeeper;
  readonly injector: Injector;
  readonly settledPage: SettledPage;
  readonly counters: BootCounters;
  readonly isLocked: () => boolean;
}

export function pageOf({ thisPage }: Pick<Parts, "thisPage">): { readonly page: PageView } {
  return { page: thisPage.now() };
}
