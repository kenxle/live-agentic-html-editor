/*
 * read-when: Adding a setting the rail remembers, or when one does not survive a reload.
 */

import { isJsonObject } from "../../../contract/json-object.ts";
import type { StoragePort } from "./browser-storage.ts";
import { requireReviewId } from "./stored-json.ts";

export const ACTIVE_FILTER = { ALL: "all", COMMENTS: "comments", EDITS: "edits" } as const;
export type ActiveFilter = (typeof ACTIVE_FILTER)[keyof typeof ACTIVE_FILTER];
export const SEND_KEY = { ENTER: "enter", MOD_ENTER: "mod_enter" } as const;
export type SendKey = (typeof SEND_KEY)[keyof typeof SEND_KEY];

export interface PillSpot {
  readonly h: "left" | "right";
  readonly x: number;
  readonly v: "top" | "bottom";
  readonly y: number;
}

export interface RailPreferences {
  readonly collapsed: boolean;
  readonly pill: PillSpot | null;
  readonly width: number | null;
  readonly present: boolean;
  readonly cards: Readonly<Record<string, true>>;
  readonly filter: ActiveFilter;
}

export interface Preferences {
  isHeld: (reviewId: string) => boolean;
  setHeld: (reviewId: string, held: boolean) => void;
  readUiPreferences: (reviewId: string) => RailPreferences;
  writeUiPreferences: (reviewId: string, value: RailPreferences) => void;
  readSendKey: () => SendKey;
  writeSendKey: (value: SendKey) => void;
  readSeenReplies: (reviewId: string) => Record<string, string>;
  writeSeenReplies: (reviewId: string, marks: Readonly<Record<string, string>>) => void;
}

const UI_PREFIX = "lahe.ui.v1:";
const HELD_PREFIX = "lahe.held.v1:";
const SEEN_PREFIX = "lahe.seenreplies.v1:";
const SEND_KEY_KEY = "lahe.sendkey.v1";

function offsetOf(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function pillOf(value: unknown): PillSpot | null {
  if (!isJsonObject(value)) return null;
  const h = value["h"];
  const v = value["v"];
  const x = offsetOf(value["x"]);
  const y = offsetOf(value["y"]);
  if ((h !== "left" && h !== "right") || (v !== "top" && v !== "bottom") || x === null || y === null) return null;
  return { h, x, v, y };
}

function cardsOf(value: unknown): Record<string, true> {
  const folded = isJsonObject(value) ? Object.keys(value).filter((id) => value[id] === true) : [];
  return Object.fromEntries(folded.map((id) => [id, true]));
}

function filterOf(value: unknown): ActiveFilter {
  return value === ACTIVE_FILTER.COMMENTS || value === ACTIVE_FILTER.EDITS ? value : ACTIVE_FILTER.ALL;
}

function railPreferences(value: unknown): RailPreferences {
  const held = isJsonObject(value) ? value : {};
  const width = offsetOf(held["width"]);
  return {
    collapsed: held["collapsed"] === true,
    pill: pillOf(held["pill"]),
    width: width === 0 ? null : width,
    present: held["present"] === true,
    cards: cardsOf(held["cards"]),
    filter: filterOf(held["filter"])
  };
}

function sendKeyOf(value: unknown): SendKey {
  return value === SEND_KEY.MOD_ENTER ? SEND_KEY.MOD_ENTER : SEND_KEY.ENTER;
}

function stringsIn(value: unknown): Record<string, string> {
  if (!isJsonObject(value)) return {};
  const strings: [string, string][] = [];
  for (const [id, mark] of Object.entries(value)) if (typeof mark === "string") strings.push([id, mark]);
  return Object.fromEntries(strings);
}

export function createPreferences(storage: StoragePort): Preferences {
  let chosenSendKey: SendKey = SEND_KEY.ENTER;

  function keyFor(prefix: string, reviewId: string): string {
    requireReviewId(reviewId);
    return prefix + reviewId;
  }

  function quietly<T>(run: () => T, otherwise: () => T): T {
    try {
      return run();
    } catch {
      return otherwise();
    }
  }

  function readQuietly(prefix: string, reviewId: string): unknown {
    return quietly(
      () => {
        const raw = storage.getItem(keyFor(prefix, reviewId));
        const parsed: unknown = raw ? JSON.parse(raw) : null;
        return parsed;
      },
      () => null
    );
  }

  function writeQuietly(run: () => void): void {
    quietly(run, () => undefined);
  }

  return {
    isHeld: (reviewId) =>
      quietly(
        () => storage.getItem(keyFor(HELD_PREFIX, reviewId)) === "1",
        () => false
      ),
    setHeld: (reviewId, held) => {
      writeQuietly(() => {
        if (held) storage.setItem(keyFor(HELD_PREFIX, reviewId), "1");
        else storage.removeItem(keyFor(HELD_PREFIX, reviewId));
      });
    },
    readUiPreferences: (reviewId) => railPreferences(readQuietly(UI_PREFIX, reviewId)),
    writeUiPreferences: (reviewId, value) => {
      writeQuietly(() => {
        storage.setItem(keyFor(UI_PREFIX, reviewId), JSON.stringify(railPreferences(value)));
      });
    },
    readSendKey: () =>
      quietly(
        () => sendKeyOf(storage.getItem(SEND_KEY_KEY) ?? chosenSendKey),
        () => chosenSendKey
      ),
    writeSendKey: (value) => {
      chosenSendKey = sendKeyOf(value);
      writeQuietly(() => {
        storage.setItem(SEND_KEY_KEY, chosenSendKey);
      });
    },
    readSeenReplies: (reviewId) => stringsIn(readQuietly(SEEN_PREFIX, reviewId)),
    writeSeenReplies: (reviewId, marks) => {
      writeQuietly(() => {
        storage.setItem(keyFor(SEEN_PREFIX, reviewId), JSON.stringify(stringsIn(marks)));
      });
    }
  };
}
