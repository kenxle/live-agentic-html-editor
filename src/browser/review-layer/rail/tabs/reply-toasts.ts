/*
 * read-when: An answer is told twice, too late, or not at all.
 */

import { REPLY_STATUS } from "../../../../contract/replies.ts";
import type { Item } from "../../../../contract/record.ts";
import { needsToSeeReply, replyStamp } from "../../../../domain/reply-unread.ts";
import { toolRoundOf } from "../../../../domain/tool-round.ts";
import { TOAST_GONE, TOAST_MAX } from "../rail-names.ts";
import type { Rail } from "../rail-types.ts";
import { aboutLine, toastLabel, toastText, waitingSentence } from "./reply-words.ts";

export interface PageLife {
  readonly announced: Set<string>;
  readonly neglected: Set<string>;
  count: { readonly toast: string; readonly ids: readonly string[] } | null;
}

export const NEGLECT_MS = 120000;

export interface ToastsPort {
  readonly rail: Pick<Rail, "showToast" | "dismissToast" | "toastInfo">;
  readonly life: PageLife;
  readonly item: (id: string) => Item | null;
  readonly unread: () => readonly Item[];
  readonly isQuiet: () => boolean;
  readonly isWatching: (item: Item) => boolean;
  readonly open: (id: string) => void;
  readonly openTabOf: (ids: readonly string[]) => void;
  readonly read: (id: string) => void;
  readonly now: () => number;
  readonly timers: Pick<Window, "setTimeout" | "clearTimeout"> | null;
}
export interface ReplyToasts {
  arrived(id: string): string | null;
  waiting(): number;
  sweep(): number;
  settled(unread: ReadonlySet<string>): void;
  forget(live: ReadonlySet<string>): void;
  delay(ms?: number): number;
  start(): void;
  stop(): void;
}

const KEY_START = "reply:";
const WAITING_END = ":waiting";
const lives = new Map<string, PageLife>();

export function lifeOf(reviewId: string): PageLife {
  const known = lives.get(reviewId);
  if (known !== undefined) return known;
  const life: PageLife = { announced: new Set(), neglected: new Set(), count: null };
  lives.set(reviewId, life);
  return life;
}

export function forgetPageLife(reviewId?: string): void {
  if (reviewId === undefined) lives.clear();
  else lives.delete(reviewId);
}

function itemOfKey(key: string): string | null {
  if (!key.startsWith(KEY_START)) return null;
  const end = key.indexOf(":", KEY_START.length);
  return end === -1 ? null : key.slice(KEY_START.length, end);
}

export function createReplyToasts(port: ToastsPort): ReplyToasts {
  const { rail, life } = port;
  let wait: number = NEGLECT_MS;
  let timer: number | null = null;
  let isDue = false;

  function schedule(): void {
    if (timer !== null || port.timers === null) return;
    timer = port.timers.setTimeout(() => {
      timer = null;
      isDue = true;
      if (!port.isQuiet()) sweep();
    }, wait);
  }

  function tell(item: Item, isWaiting: boolean): string | null {
    const reply = item.reply;
    if (!reply) return null;
    const shown = rail.showToast({
      key: KEY_START + item.id + ":" + (replyStamp(item) ?? "") + (isWaiting ? WAITING_END : ""),
      label: toastLabel(reply),
      text: toastText(reply),
      about: aboutLine(item),
      sticky: isWaiting || reply.status === REPLY_STATUS.QUESTION,
      onOpen: () => {
        port.open(item.id);
      },
      onGone: (why) => {
        if (why === TOAST_GONE.USER) port.read(item.id);
        if (why !== TOAST_GONE.TIMEOUT) return;
        life.neglected.add(item.id);
        schedule();
      }
    });
    if (shown !== null) life.announced.add(item.id);
    return shown;
  }

  function takeCountDown(): void {
    const count = life.count;
    life.count = null;
    if (count !== null) rail.dismissToast(count.toast, TOAST_GONE.REPLACED);
  }

  function tellCount(items: readonly Item[]): void {
    takeCountDown();
    const ids = items.map((item) => item.id);
    const toast = rail.showToast({
      label: "Waiting",
      text: waitingSentence({
        total: items.length,
        questions: items.filter((item) => item.reply?.status === REPLY_STATUS.QUESTION).length
      }),
      about: "Open the review to read them.",
      sticky: true,
      onOpen: () => {
        port.openTabOf(ids);
      },
      onGone: () => {
        if (life.count?.toast === toast) life.count = null;
      }
    });
    if (toast !== null) life.count = { toast, ids };
  }

  function tellWaiting(items: readonly Item[]): void {
    if (items.length > TOAST_MAX) tellCount(items);
    else for (const item of items) tell(item, true);
  }

  function sweep(): number {
    if (port.isQuiet()) return 0;
    isDue = false;
    const onScreen = new Set(rail.toastInfo().toasts.map((toast) => itemOfKey(toast.key)));
    const unread = new Map(port.unread().map((item) => [item.id, item]));
    const left = [...life.neglected].flatMap((id) => (onScreen.has(id) ? [] : (unread.get(id) ?? [])));
    tellWaiting(left);
    return left.length;
  }

  const age = (item: Item): number => {
    const at = Date.parse(item.reply?.at ?? "");
    return Number.isNaN(at) ? 0 : port.now() - at;
  };
  const isRead = (id: string, unread: ReadonlySet<string>): boolean => !unread.has(id) && port.item(id) !== null;

  return {
    sweep,
    arrived: (id) => {
      const item = port.item(id);
      if (port.isQuiet() || item === null || toolRoundOf(item) !== null) return null;
      return needsToSeeReply(item.reply) && !port.isWatching(item) ? tell(item, false) : null;
    },
    waiting: () => {
      if (port.isQuiet()) return 0;
      const untold = port.unread().filter((item) => !life.announced.has(item.id) && !port.isWatching(item));
      const old = untold.filter((item) => age(item) >= wait);
      for (const item of untold) if (!old.includes(item)) tell(item, false);
      for (const item of old) life.announced.add(item.id);
      tellWaiting(old);
      return untold.length;
    },
    settled: (unread) => {
      const count = life.count;
      if (count !== null && (unread.size === 0 || count.ids.some((id) => isRead(id, unread)))) {
        takeCountDown();
        for (const id of count.ids) life.neglected.add(id);
        schedule();
      }
      for (const id of life.neglected) if (isRead(id, unread)) life.neglected.delete(id);
      for (const toast of rail.toastInfo().toasts) {
        const id = toast.key.endsWith(WAITING_END) ? itemOfKey(toast.key) : null;
        if (id !== null && !unread.has(id)) rail.dismissToast(toast.id, TOAST_GONE.REPLACED);
      }
    },
    forget: (live) => {
      for (const ids of [life.announced, life.neglected]) for (const id of ids) if (!live.has(id)) ids.delete(id);
    },
    delay: (ms) => {
      if (ms !== undefined && ms > 0) wait = ms;
      return wait;
    },
    start: () => {
      if (isDue) sweep();
      else if (life.neglected.size > 0) schedule();
    },
    stop: () => {
      if (timer !== null) port.timers?.clearTimeout(timer);
      timer = null;
    }
  };
}
