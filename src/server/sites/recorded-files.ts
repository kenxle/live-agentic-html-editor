/*
 * read-when: Changing which files a review recorded, or which folders its pages are served from.
 */

import fs from "node:fs";
import path from "node:path";
import { isMarkdown } from "../rendering/markdown-source.ts";
import { likely, realOrNull } from "../store/real-paths.ts";
import type { ReviewMeta } from "../store/review-files.ts";

export type RecordedPaths = Pick<ReviewMeta, "target_path" | "target_paths" | "source_path" | "source_paths">;

export interface RecordedPlace {
  readonly text: string;
  readonly file: string;
  readonly base: string;
  readonly folder: string;
}

export interface RecordedPlaces {
  readonly targets: readonly RecordedPlace[];
  readonly sources: readonly RecordedPlace[];
  readonly files: readonly RecordedPlace[];
}

const placesHeld = new WeakMap<RecordedPaths, RecordedPlaces>();

function textsIn(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((one): one is string => typeof one === "string" && one !== "") : [];
}

export function targetsOf(review: RecordedPaths): readonly string[] {
  const targets = textsIn(review.target_paths);
  const one = review.target_path;
  return typeof one === "string" && one !== "" && !targets.includes(one) ? [...targets, one] : targets;
}

function markdownOnce(files: readonly string[]): readonly string[] {
  return [...new Set(files.filter((file) => isMarkdown(file)))];
}

export function markdownSourcesOf(review: RecordedPaths): readonly string[] {
  return markdownOnce([...textsIn([review.source_path]), ...textsIn(review.source_paths)]);
}

export function sourceOrderOf(review: RecordedPaths): readonly string[] {
  const all = textsIn(review.source_paths);
  const [first] = textsIn([review.source_path]);
  return markdownOnce(first === undefined || all.includes(first) ? all : [first, ...all]);
}

export function recordedFiles(review: RecordedPaths): readonly string[] {
  return [...targetsOf(review), ...markdownSourcesOf(review)];
}

export function placeOf(text: string): RecordedPlace {
  const file = path.resolve(text);
  return { text, file, base: path.basename(text), folder: path.dirname(file) };
}

export function placesOf(review: RecordedPaths): RecordedPlaces {
  const held = placesHeld.get(review);
  if (held !== undefined) return held;
  const targets = targetsOf(review).map(placeOf);
  const sources = markdownSourcesOf(review).map(placeOf);
  const places = { targets, sources, files: [...targets, ...sources] };
  if (Object.isFrozen(review)) placesHeld.set(review, places);
  return places;
}

function mayBe(place: RecordedPlace, real: string): boolean {
  return place.file === real || likely(place.file) === real;
}

export function namesFile(place: RecordedPlace, real: string): boolean {
  return mayBe(place, real) && (realOrNull(place.text) ?? place.file) === real;
}

export function recordsFile(review: RecordedPaths, asked: readonly string[], real: string | null): boolean {
  const base = real === null ? null : path.basename(real);
  return placesOf(review).files.some(
    (place) =>
      asked.includes(place.text) || (real !== null && place.base === base && mayBe(place, real) && realOrNull(place.text) === real)
  );
}

function servedFrom(target: string): string | null {
  try {
    if (fs.statSync(target).isDirectory()) return target;
  } catch {
    return null;
  }
  return path.dirname(target);
}

export function servedRootsOf(review: RecordedPaths): readonly string[] {
  const sources = markdownSourcesOf(review);
  const folders = sources.length > 0 ? sources.map((one) => path.dirname(one)) : targetsOf(review).map(servedFrom);
  return folders.flatMap((folder) => {
    const real = folder === null ? null : realOrNull(folder);
    return real === null ? [] : [real];
  });
}

export function mayServeFrom(review: RecordedPaths, test: (folder: string) => boolean): boolean {
  const places = placesOf(review);
  if (places.sources.length > 0) return places.sources.some((place) => test(likely(place.folder)));
  return places.targets.some((place) => test(likely(place.file)) || test(likely(place.folder)));
}

export function servesFrom(review: RecordedPaths, root: string): boolean {
  return mayServeFrom(review, (folder) => folder === root) && servedRootsOf(review).includes(root);
}
