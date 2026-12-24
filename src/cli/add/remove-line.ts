/*
 * read-when: Changing what lahe add --remove takes out of a page, or which file beside it.
 */

import fs from "node:fs";
import path from "node:path";
import { CLI_EXIT } from "../../contract/agent-commands.ts";
import { removeScriptLine } from "../../server/sites/script-line.ts";
import { visible } from "../../server/store/helper-log.ts";
import { reviewsRoot } from "../../server/store/state-dir.ts";
import { stateDirFrom } from "../server/command.ts";
import type { Streams } from "../server/command.ts";
import { LAYER, LAYER_NAME } from "./layer-copy.ts";
import { classify } from "./target.ts";

const NOTHING_IN_A_FOLDER = [
  "  There is nothing to take out. A folder reviewed this way is served by a server of ours,",
  "  which puts the script line into each response and never into a file. Close the agent",
  "  session instead and the server goes with it: lahe session close <id>.",
  ""
];
const NOTHING_IN_AN_APP = [
  "  Nothing was edited, because `add` never edited this. It printed a line for you to",
  "  paste into your layout: delete that line (the one carrying data-lahe-review) and the",
  "  lahe setup comment above it.",
  ""
];

function isSameFile(one: string, other: string): boolean {
  try {
    return fs.readFileSync(one).equals(fs.readFileSync(other));
  } catch {
    return false;
  }
}

function takeCopyOut(target: string): readonly string[] {
  const copy = path.join(path.dirname(target), LAYER_NAME);
  if (!fs.existsSync(copy)) return [];
  if (!fs.existsSync(LAYER)) {
    return [
      "  " + LAYER_NAME + " sits beside the page, and this clone has no built library to compare it",
      "  against, so it was left alone."
    ];
  }
  if (!isSameFile(copy, LAYER)) {
    return [
      "  " + LAYER_NAME + " sits beside the page but is not the library this clone builds, so it is",
      "  somebody else's file and was left alone."
    ];
  }
  try {
    fs.unlinkSync(copy);
    return ["  Removed " + copy + ", the fallback copy of the library, byte for byte the built one."];
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    return ["  " + LAYER_NAME + " sits beside the page and could not be removed (" + why + ")."];
  }
}

export function removeLine(target: string, stateDir: string | null, streams: Streams): number {
  const kind = classify(target);
  if (kind !== "static") {
    const why = kind === "static-folder" ? NOTHING_IN_A_FOLDER : NOTHING_IN_AN_APP;
    streams.out(["lahe add --remove: " + target, "", ...why].join("\n"));
    return CLI_EXIT.OK;
  }
  const stripped = removeScriptLine(fs.readFileSync(target, "utf8"));
  if (stripped === null) {
    streams.out("lahe add --remove: " + target + " carries no lahe script line. Nothing to take out.\n");
    return CLI_EXIT.OK;
  }
  fs.writeFileSync(target, stripped.html);
  const found = stateDirFrom(stateDir);
  streams.out(
    [
      "lahe add --remove: " + target,
      "",
      "  Took out the script line for review " + visible(stripped.review) + ".",
      ...takeCopyOut(target),
      "  That review's history is still in " + (found.ok ? reviewsRoot(found.dir) : "the helper's state directory") + ".",
      "  Stop the helper and delete that directory to forget it. See `Removing it` in the README.",
      ""
    ].join("\n")
  );
  return CLI_EXIT.OK;
}
