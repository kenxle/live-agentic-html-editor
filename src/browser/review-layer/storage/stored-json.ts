/*
 * read-when: Adding a stored value whose loss must be loud, or when a full storage is not reported.
 */

import { failure } from "../../../contract/failures.ts";
import type { Failure } from "../../../contract/failures.ts";
import type { StoragePort } from "./browser-storage.ts";

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export class StorageRefused extends Error {
  readonly failure: Failure;

  constructor(key: string, refusal: unknown) {
    const why = failure("STORAGE_QUOTA", messageOf(refusal));
    super("store: " + why.message + " (key " + key + ")");
    this.failure = why;
  }
}

export function requireReviewId(reviewId: unknown): void {
  if (typeof reviewId !== "string" || reviewId === "") {
    throw new TypeError("store: a review id is needed, a non-empty string");
  }
}

export function readJson(storage: StoragePort, key: string): unknown {
  const raw = storage.getItem(key);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed;
  } catch (err) {
    throw new Error("store: " + key + " is not readable JSON (" + messageOf(err) + ")");
  }
}

export function writeText(storage: StoragePort, key: string, text: string): void {
  try {
    storage.setItem(key, text);
  } catch (err) {
    throw new StorageRefused(key, err);
  }
}

export function writeJson(storage: StoragePort, key: string, value: unknown): void {
  writeText(storage, key, JSON.stringify(value));
}
