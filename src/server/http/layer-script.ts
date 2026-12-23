/*
 * read-when: Changing how the review layer's built file is read and served, or when a rebuilt one is picked up.
 */

import fs from "node:fs";
import path from "node:path";

const BUILT = path.join(import.meta.dirname, "..", "..", "..", "dist", "lahe-layer.js");

export interface LayerScript {
  readonly path: string;
  readonly source: string;
  readonly bytes: number;
}

function keyOf(file: string): string | null {
  try {
    const stat = fs.statSync(file);
    return String(stat.mtimeMs) + ":" + String(stat.size);
  } catch {
    return null;
  }
}

export function loadLibrary(file: string = BUILT): LayerScript {
  let key = keyOf(file);
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    throw new Error("the built library is missing (" + file + "). Build it once with `npm run build:layer`, then serve again.");
  }

  function current(): string {
    const now = keyOf(file);
    if (now === null || now === key) return text;
    try {
      text = fs.readFileSync(file, "utf8");
      key = now;
    } catch {
      return text;
    }
    return text;
  }

  return {
    path: file,
    get source() {
      return current();
    },
    get bytes() {
      return Buffer.byteLength(current(), "utf8");
    }
  };
}
