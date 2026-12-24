/*
 * read-when: Changing what lahe menubar checks before it shows or rebuilds the icon, or what it prints.
 */

import path from "node:path";
import { CLI_EXIT } from "../../contract/agent-commands.ts";
import { appendMenuBarLog, LOG_FILE, rebuildNow, showApp } from "../../server/menu-bar/app.ts";
import type { AppOptions, Restart } from "../../server/menu-bar/app.ts";
import { FAILED } from "../../server/menu-bar/build.ts";
import { stateDirFrom } from "../server/command.ts";
import type { Streams } from "../server/command.ts";

export interface MenuBarAsk {
  readonly action: "show" | "rebuild";
  readonly stateDir: string | null;
}

export interface MenuBarSeams {
  readonly platform?: NodeJS.Platform | undefined;
  readonly isTTY?: boolean | undefined;
  readonly home?: string | undefined;
  readonly uid?: number | undefined;
  readonly label?: string | undefined;
  readonly runner?: AppOptions["runner"];
  readonly arch?: string | undefined;
}

const RESTART_SAID: Readonly<Record<Restart, string>> = {
  restarted: "restarted it.",
  "was-not-running": "it was not running, so it was left as it was.",
  "other-folder": "the icon's login item belongs to another state folder, so nothing was restarted.",
  failed: "it could not be restarted. Run `lahe menubar show` to start it.",
  unknown: "macOS did not say whether it was running, so it was not restarted. Run `lahe menubar show` to be sure."
};

export async function runMenubar(ask: MenuBarAsk, streams: Streams, seams: MenuBarSeams): Promise<number> {
  if ((seams.platform ?? process.platform) !== "darwin") {
    streams.err("lahe menubar: the menu bar icon is macOS only.\n");
    return 1;
  }
  const isTTY = seams.isTTY ?? (process.stdin.isTTY && process.stdout.isTTY);
  if (ask.action === "show" && !isTTY) {
    streams.err(
      "lahe menubar show needs a terminal: only a person brings back an icon they hid.\n" +
        "An agent asks the human to type `! lahe menubar show`.\n"
    );
    return 1;
  }
  const found = stateDirFrom(ask.stateDir);
  if (!found.ok) {
    streams.err("lahe menubar: " + found.why + "\n");
    return 1;
  }
  const { dir } = found;
  const options = {
    stateDir: dir,
    home: seams.home,
    uid: seams.uid,
    label: seams.label,
    runner: seams.runner,
    arch: seams.arch
  };

  if (ask.action === "show") {
    const shown = await showApp(options);
    if (!shown.ok) {
      streams.err("lahe menubar: " + shown.message + "\n");
      return 1;
    }
    streams.out("lahe menubar: the icon is back in the menu bar.\n");
    return CLI_EXIT.OK;
  }

  const log = path.join(dir, LOG_FILE);
  let rebuilt: Awaited<ReturnType<typeof rebuildNow>>;
  try {
    rebuilt = await rebuildNow(options);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    appendMenuBarLog(dir, "rebuild crashed: " + why);
    streams.err("lahe menubar: the rebuild failed: " + why + "\n  Its log is " + log + ".\n");
    return 1;
  }
  if (!rebuilt.ok) {
    const kept = rebuilt.code === FAILED.NOT_INSTALLED ? "" : "\n  The old app is unchanged. Its log is " + log + ".";
    streams.err("lahe menubar: " + rebuilt.message + kept + "\n");
    return 1;
  }
  streams.out("lahe menubar: rebuilt " + rebuilt.app + "; " + RESTART_SAID[rebuilt.restart] + "\n");
  return CLI_EXIT.OK;
}
