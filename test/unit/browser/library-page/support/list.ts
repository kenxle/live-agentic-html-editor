/*
 * read-when: A Library page unit test needs the fixture list, a changed copy of it, or the view built from one.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isJsonObject } from "../../../../../src/contract/json-object.ts";
import { readLibrary } from "../../../../../src/browser/library-page/library.ts";
import type { Library } from "../../../../../src/browser/library-page/library.ts";
import type { RowView } from "../../../../../src/browser/library-page/row-view.ts";
import { initialState, withExpanded, withFetch, withCardMore, withMoreDrawn } from "../../../../../src/browser/library-page/state.ts";
import type { PageState } from "../../../../../src/browser/library-page/state.ts";
import { build } from "../../../../../src/browser/library-page/view-model.ts";
import type { CardView, LibraryView, SectionView } from "../../../../../src/browser/library-page/view-model.ts";

export const NOW: number = Date.parse("2026-09-28T16:00:00.000Z");
export const DAY: number = 24 * 60 * 60 * 1000;
export const UTC = { timeZone: "UTC" } as const;

export type Raw = Record<string, unknown>;
export interface RawSession extends Raw {
  reviews: Raw[];
}
export interface RawList extends Raw {
  attached: unknown;
  notice: unknown;
  sessions: RawSession[];
}

export function isRaw(value: unknown): value is Raw {
  return isJsonObject(value);
}

function isRawList(value: unknown): value is RawList {
  if (!isRaw(value)) return false;
  const sessions: unknown = value["sessions"];
  return Array.isArray(sessions) && sessions.every((s: unknown) => isRaw(s) && Array.isArray(s["reviews"]));
}

const FIXTURE = readFileSync(join(import.meta.dirname, "..", "..", "..", "..", "fixtures", "catalog_list.json"), "utf8");

export function freshList(): RawList {
  const value: unknown = JSON.parse(FIXTURE);
  assert.ok(isRawList(value));
  return value;
}

export function sessionIn(list: RawList, id: string): RawSession {
  const found = list.sessions.find((s) => s["id"] === id);
  assert.ok(found, "no session " + id);
  return found;
}

export function reviewIn(list: RawList, id: string): Raw {
  for (const session of list.sessions) {
    const found = session.reviews.find((r) => r["id"] === id);
    if (found) return found;
  }
  throw new Error("no review " + id);
}

export function rawIn(object: Raw, key: string): Raw {
  const value = object[key];
  assert.ok(isRaw(value), key + " is not an object");
  return value;
}

export function read(list: unknown): Library {
  const library = readLibrary(list);
  assert.ok(library, "the list reads");
  return library;
}

export function okState(): PageState {
  return withFetch(initialState(), { ok: true });
}

export function view(list: unknown, state: PageState = okState(), now: number = NOW): LibraryView {
  return build(list === null ? null : read(list), state, now, UTC);
}

export function wide(library: Library, state: PageState): PageState {
  let next = state;
  for (let i = 0; i < 400; i += 1) next = withMoreDrawn(next);
  for (const card of library.cards) {
    for (const id of [card.id, card.id + ":earlier"]) {
      next = withExpanded(next, id, true);
      next = withCardMore(next, id, true);
    }
  }
  return next;
}

export function allCards(v: LibraryView): readonly CardView[] {
  return v.sections.flatMap((s) => s.cards);
}

export function allRows(v: LibraryView): readonly RowView[] {
  const rows = allCards(v).flatMap((c) => c.rows);
  return v.missing?.shown === true ? rows.concat(v.missing.rows) : rows;
}

export function rowIn(v: LibraryView, id: string): RowView {
  const found = allRows(v).filter((r) => r.id === id);
  assert.equal(found.length, 1, "row " + id + " appears exactly once in the view");
  const [row] = found;
  assert.ok(row);
  return row;
}

export function rowOf(list: unknown, id: string, state: PageState = okState(), now: number = NOW): RowView {
  const library = read(list);
  return rowIn(build(library, wide(library, state), now, UTC), id);
}

export function cardIn(v: LibraryView, id: string): CardView {
  const found = allCards(v).filter((c) => c.id === id);
  assert.equal(found.length, 1, "card " + id + " appears exactly once in the view");
  const [card] = found;
  assert.ok(card);
  return card;
}

export function sectionIn(v: LibraryView, id: string): SectionView {
  const found = v.sections.find((s) => s.id === id);
  assert.ok(found, "no section " + id);
  return found;
}

export function noticesOf(row: RowView): readonly string[] {
  return row.notices.map((n) => n.text);
}
