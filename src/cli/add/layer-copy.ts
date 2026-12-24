/*
 * read-when: Changing the copy of the built layer that lahe add puts beside a page, or where the built one is.
 */

import fs from "node:fs";
import path from "node:path";
import { CLONE } from "../server/clone.ts";

export const LAYER_NAME = "lahe-layer.js";
export const LAYER: string = path.join(CLONE, "dist", LAYER_NAME);

export function copyLayerBeside(page: string): void {
  fs.copyFileSync(LAYER, path.join(path.dirname(page), LAYER_NAME));
}
