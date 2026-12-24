/*
 * read-when: Changing what lahe style add or list does with a folder, or what it prints about a style.
 */

import { CLI_EXIT } from "../../contract/agent-commands.ts";
import { clean } from "../../server/rendering/style-check.ts";
import { FOLDER_HELP, install } from "../../server/rendering/style-install.ts";
import { list } from "../../server/rendering/styles.ts";
import { stylesRoot } from "../../server/store/state-dir.ts";
import type { Streams } from "../server/command.ts";

const EXIT_REFUSED = 1;

export type StyleAsk = { readonly action: "add"; readonly folders: readonly string[] } | { readonly action: "list" };

function padded(text: string, width: number): string {
  return text.padEnd(width) + "  ";
}

export function addStyles(dir: string, folders: readonly string[], streams: Streams): number {
  let refused = 0;
  for (const folder of folders) {
    const result = install(dir, folder);
    if (result.ok) {
      streams.out("installed " + result.id + " (" + clean(result.name) + ")" + (result.replaced ? ", replacing the earlier install" : "") + "\n");
    } else {
      refused += 1;
      streams.err("lahe style add: refused " + clean(folder) + ": " + clean(result.reason) + "\n");
    }
  }
  if (refused > 0) streams.err("\n" + FOLDER_HELP + "\n");
  if (folders.length > refused) streams.out("styles folder: " + stylesRoot(dir) + "\n");
  return refused > 0 ? EXIT_REFUSED : CLI_EXIT.OK;
}

export function listStyles(dir: string, streams: Streams): number {
  const entries = list(dir);
  if (entries.length === 0) {
    streams.out("no styles installed. Add one with `lahe style add <folder>`.\n");
    return CLI_EXIT.OK;
  }
  const good = entries.filter((entry) => entry.ok);
  const idWidth = Math.max(0, ...entries.map((entry) => entry.id.length));
  const nameWidth = Math.max(0, ...good.map((entry) => entry.metadata.name.length));
  for (const entry of good) {
    const line = padded(entry.id, idWidth) + padded(clean(entry.metadata.name), nameWidth) + (entry.metadata.version || "-");
    streams.out(line.replace(/\s+$/, "") + "\n");
  }
  for (const entry of entries) {
    if (!entry.ok) streams.out(padded(entry.id, idWidth) + "refused: " + clean(entry.reason) + "\n");
  }
  return CLI_EXIT.OK;
}
