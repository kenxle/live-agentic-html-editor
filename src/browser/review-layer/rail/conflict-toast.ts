/*
 * read-when: Changing when the conflict toast shows, what it says or where pressing it goes, or when a clash goes unannounced.
 */

export const SEEN_PREFIX = "lahe:conflict-notices:";

const SEEN_MAX = 50;
const LABEL = "Conflict";
const TITLE_ONE = "Your edit clashed with a change to the page";
const BODY_ONE = "Nothing is lost. Both versions are on the thread. Click to choose which to keep.";
const BODY_MANY = "Nothing is lost. Both versions are on each thread. Click to choose which to keep.";

export function titleFor(count: number): string {
  return count <= 1 ? TITLE_ONE : String(count) + " of your edits clashed with changes to the page";
}

export function bodyFor(count: number): string {
  return count <= 1 ? BODY_ONE : BODY_MANY;
}

export type ToastGoneReason = "user" | "timeout" | "replaced";
export interface ConflictToastSpec {
  readonly key: string;
  readonly label: string;
  readonly text: string;
  readonly about: string;
  readonly sticky: true;
  onOpen(): void;
  onGone(reason: ToastGoneReason): void;
}
export interface ConflictScrollTarget {
  scrollIntoView(options: { readonly block: "nearest" }): void;
}
export interface ConflictCardNode extends ConflictScrollTarget {
  tabIndex: number;
  focus(): void;
  querySelector(selector: string): ConflictScrollTarget | null;
}
export interface ConflictRail<I> {
  showToast(spec: ConflictToastSpec): string | null;
  dismissToast(id: string, reason: ToastGoneReason): unknown;
  collapse(collapsed: boolean): unknown;
  selectTab(tab: string): unknown;
  paneForItem(item: I): string;
  revealCard(id: string): unknown;
  setCardCollapsed(id: string, collapsed: boolean): unknown;
  cardNode(id: string): ConflictCardNode | null;
}
export interface ConflictStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
export interface ConflictRecord {
  readonly rev: number;
}
export interface ConflictToastOptions<I extends ConflictRecord> {
  readonly rail: ConflictRail<I>;
  readonly reviewId: string;
  readonly storage: ConflictStorage | null;
  conflictIds(): readonly string[];
  itemById(id: string): I | null;
  isHidden?(): boolean;
}
export interface ConflictToastInfo {
  readonly standing: { readonly toastId: string; readonly ids: readonly string[] } | null;
  readonly raised: readonly string[];
  readonly dealt: readonly string[];
}
export interface ConflictToasts {
  sync(): string | null;
  resolved(id: string): void;
  info(): ConflictToastInfo;
}

interface Conflict {
  readonly id: string;
  readonly key: string;
}

interface NoticeState {
  readonly raised: string[];
  readonly dealt: string[];
}

interface Standing {
  toastId: string;
  conflicts: readonly Conflict[];
}

function keyFor(id: string, rev: number): string {
  return id + ":" + String(rev);
}

function recordIdOf(key: string): string {
  return key.slice(0, key.lastIndexOf(":"));
}

function stringsIn(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((one: unknown): one is string => typeof one === "string") : [];
}

function parseNotices(text: string | null): NoticeState {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(text ?? "null");
  } catch {
    parsed = null;
  }
  if (typeof parsed !== "object" || parsed === null) return { raised: [], dealt: [] };
  return {
    raised: "raised" in parsed ? stringsIn(parsed.raised) : [],
    dealt: "dealt" in parsed ? stringsIn(parsed.dealt) : []
  };
}

function union(first: readonly string[], second: readonly string[]): string[] {
  return [...new Set([...first, ...second])];
}

export function createConflictToasts<I extends ConflictRecord>(options: ConflictToastOptions<I>): ConflictToasts {
  const { rail, storage } = options;
  const storageKey = SEEN_PREFIX + options.reviewId;
  let memory: NoticeState = { raised: [], dealt: [] };
  let standing: Standing | null = null;
  let lastOpen: readonly string[] = [];
  let raises = 0;

  function readStored(): string | null {
    try {
      return storage?.getItem(storageKey) ?? null;
    } catch {
      return null;
    }
  }

  function readState(): NoticeState {
    const stored = parseNotices(readStored());
    return { raised: union(memory.raised, stored.raised), dealt: union(memory.dealt, stored.dealt) };
  }

  function writeState(state: NoticeState): void {
    memory = { raised: state.raised.slice(-SEEN_MAX), dealt: state.dealt.slice(-SEEN_MAX) };
    try {
      storage?.setItem(storageKey, JSON.stringify(memory));
    } catch {
      return;
    }
  }

  function markDealt(keys: readonly string[]): void {
    const state = readState();
    writeState({ raised: state.raised, dealt: union(state.dealt, keys) });
  }

  function forget(ids: ReadonlySet<string>): void {
    const keep = (key: string): boolean => !ids.has(recordIdOf(key));
    const state = readState();
    const next = { raised: state.raised.filter(keep), dealt: state.dealt.filter(keep) };
    if (next.raised.length !== state.raised.length || next.dealt.length !== state.dealt.length) writeState(next);
  }

  function openConflicts(): Conflict[] {
    return options.conflictIds().flatMap((id) => {
      const item = options.itemById(id);
      return item === null ? [] : [{ id, key: keyFor(id, item.rev) }];
    });
  }

  function dropStanding(): void {
    if (standing === null) return;
    const { toastId } = standing;
    standing = null;
    rail.dismissToast(toastId, "replaced");
  }

  function openCard(ids: readonly string[]): void {
    const flagged = options.conflictIds();
    const id = ids.find((candidate) => flagged.includes(candidate)) ?? ids[0];
    rail.collapse(false);
    if (id === undefined) return;
    const item = options.itemById(id);
    if (item !== null) rail.selectTab(rail.paneForItem(item));
    rail.revealCard(id);
    rail.setCardCollapsed(id, false);
    const node = rail.cardNode(id);
    if (node === null) return;
    (node.querySelector("[data-lahe-conflict]") ?? node).scrollIntoView({ block: "nearest" });
    node.tabIndex = -1;
    node.focus();
  }

  function raise(conflicts: readonly Conflict[]): string | null {
    raises += 1;
    const ids = conflicts.map((conflict) => conflict.id);
    const mine: Standing = { toastId: "", conflicts };
    const toastId = rail.showToast({
      key: "conflict:" + String(raises) + ":" + ids.join(","),
      label: LABEL,
      text: titleFor(ids.length),
      about: bodyFor(ids.length),
      sticky: true,
      onOpen() {
        openCard(mine.conflicts.map((conflict) => conflict.id));
      },
      onGone(reason) {
        if (standing === mine) standing = null;
        if (reason === "user") markDealt(mine.conflicts.map((conflict) => conflict.key));
      }
    });
    if (toastId === null) return null;
    mine.toastId = toastId;
    standing = mine;
    return toastId;
  }

  function sync(): string | null {
    const open = openConflicts();
    const openIds = new Set(open.map((conflict) => conflict.id));
    const closed = lastOpen.filter((id) => !openIds.has(id));
    lastOpen = [...openIds];
    if (closed.length > 0) forget(new Set(closed));

    if (standing !== null) {
      standing.conflicts = standing.conflicts.filter((conflict) => openIds.has(conflict.id));
      if (standing.conflicts.length === 0) dropStanding();
    }

    if (open.length === 0 || options.isHidden?.() === true) return null;
    const state = readState();
    const named = standing?.conflicts ?? [];
    const fresh = open.filter(
      (conflict) => !state.dealt.includes(conflict.key) && !named.some((one) => one.id === conflict.id)
    );
    if (fresh.length === 0) return null;
    writeState({ raised: union(state.raised, fresh.map((conflict) => conflict.key)), dealt: state.dealt });
    dropStanding();
    return raise([...named, ...fresh]);
  }

  return {
    sync,
    resolved(id) {
      const item = options.itemById(id);
      if (item !== null) markDealt([keyFor(id, item.rev)]);
      sync();
    },
    info() {
      const state = readState();
      return {
        standing:
          standing === null ? null : { toastId: standing.toastId, ids: standing.conflicts.map((conflict) => conflict.id) },
        raised: state.raised,
        dealt: state.dealt
      };
    }
  };
}
