/*
 * read-when: Changing the copy of the built layer that lahe add puts beside a page, or where the built one is.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { CLONE } from "../server/clone.ts";

export const LAYER_NAME = "lahe-layer.js";
export const LAYER: string = path.join(CLONE, "dist", LAYER_NAME);

export function copyLayerBeside(page: string): void {
  const folder = path.dirname(page);
  const made = path.join(folder, "." + LAYER_NAME + "." + crypto.randomBytes(6).toString("hex"));
  try {
    fs.copyFileSync(LAYER, made, fs.constants.COPYFILE_EXCL);
    fs.renameSync(made, path.join(folder, LAYER_NAME));
  } catch (error) {
    fs.rmSync(made, { force: true });
    throw error;
  }
}
