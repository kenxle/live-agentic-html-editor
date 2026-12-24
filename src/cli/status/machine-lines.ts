/*
 * read-when: Changing the lines at the top of lahe status: the pages port, the login item or the menu bar.
 */

import path from "node:path";
import { PAGES } from "../../contract/site-addresses.ts";
import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { appState, LOG_FILE } from "../../server/menu-bar/app.ts";
import { readInstall, reinstallReason } from "../../server/system/install-record.ts";
import type { CommandRunner } from "../../server/system/service-manager.ts";
import { localTime } from "../../server/system/stop-hold.ts";
import { lookOnce } from "../server/find-server.ts";
import { portTaken } from "../server/port-holder.ts";
import { DEFAULT_PORT } from "../../contract/helper-address.ts";
import { configuredPagesPort } from "./served-at.ts";
import { clip } from "./status-text.ts";

export type ServerSeen = "up" | "starting" | "silent" | "none" | "stranger";

export interface MenuBarSeams {
  readonly runner?: CommandRunner | undefined;
  readonly platform?: string | undefined;
  readonly uid?: number | undefined;
  readonly home?: string | undefined;
  readonly menubarLabel?: string | undefined;
}

function isSilent(server: ServerSeen): boolean {
  return server === "silent" || server === "starting";
}

function optionState(option: unknown): string {
  const held = isJsonObject(option) ? option : {};
  const reason = typeof held["reason"] === "string" && held["reason"] !== "" ? " (" + held["reason"] + ")" : "";
  return (held["on"] === true ? "on" : "off") + ", " + (held["verified"] === true ? "checked" : "not checked") + reason;
}

function textOf(value: unknown, otherwise: string): string {
  return typeof value === "string" && value !== "" ? value : otherwise;
}

const NOT_KNOWN = "pages     the helper did not answer just now, so where it serves pages is not known. Run this again";

export async function ourServerStarting(dir: string): Promise<boolean> {
  return (await lookOnce(dir, DEFAULT_PORT)).state === "starting";
}

export async function pagesLines(
  ready: JsonObject | null,
  server: ServerSeen,
  isOurServerStarting: () => Promise<boolean> = () => Promise.resolve(false)
): Promise<readonly string[]> {
  if (isSilent(server)) return [NOT_KNOWN, ""];
  const pages = ready?.["pages"];
  if (server === "up" && isJsonObject(pages) && Number.isInteger(pages["port"])) {
    const forward = isJsonObject(pages["port_free"]) ? pages["port_free"] : {};
    const names = isJsonObject(pages["lahe_names"]) ? pages["lahe_names"] : {};
    const port = String(pages["port"]);
    return [
      "pages     port " + port + "; addresses end in ." + String(pages["printed_ending"]) +
        " because " + textOf(pages["printed_ending_reason"], PAGES.PRINTED_ENDING_REASON),
      "          " + (forward["verified"] === true
        ? "addresses print without the port, because the port-80 forward is set up and checked"
        : "addresses print with :" + port + " (port-80 forward: " + textOf(forward["reason"], PAGES.PORT_FREE_OFF_REASON) + ")"),
      "          port-80 forward: " + optionState(forward),
      "          .lahe names: " + optionState(names) +
        (names["verified"] === true ? "; <name>.lahe answers too, and addresses still print .lahe.localhost" : ""),
      ""
    ];
  }
  const port = configuredPagesPort();
  if (await portTaken(port)) {
    if (await isOurServerStarting()) return [NOT_KNOWN, ""];
    return [
      "pages     port " + String(port) + " is taken by another program, so a helper started now could not serve pages.",
      "          Free that port, then run lahe review again.",
      ""
    ];
  }
  return [
    "pages     no helper is running; one started now serves pages on port " + String(port) +
      " at addresses ending in ." + PAGES.PRINTED_ENDING,
    ""
  ];
}

export function installLines(dir: string, ready: JsonObject | null, server: ServerSeen): readonly string[] {
  const out: string[] = [];
  const install = ready?.["install"];
  const running = server === "up";
  if (running && isJsonObject(install) && typeof install["system"] === "string" && install["system"] !== "") {
    out.push(
      "install   login item " + textOf(install["label"], "") + " (" + install["system"] +
        ") runs the helper; it does not stop when quiet"
    );
  } else if (running && ready !== null && ready["always_on"] !== true) {
    out.push("install   none; a lahe command starts the helper when it is needed, and it stops when quiet");
  }
  let reinstall: string | null;
  try {
    reinstall = reinstallReason(readInstall(dir));
  } catch {
    reinstall = null;
  }
  if (reinstall !== null && reinstall !== "") out.push("install   " + reinstall);
  if (out.length > 0) out.push("");
  return out;
}

export async function menubarLines(dir: string, seams: MenuBarSeams = {}): Promise<readonly string[]> {
  if ((seams.platform ?? process.platform) !== "darwin") return [];
  let state: Awaited<ReturnType<typeof appState>>;
  try {
    state = await appState({
      stateDir: dir,
      runner: seams.runner,
      uid: seams.uid,
      home: seams.home,
      label: seams.menubarLabel,
      platform: "darwin"
    });
  } catch {
    return [];
  }
  let icon: string;
  if (!state.installed) {
    icon = "not installed; `lahe install --menu-bar` adds the icon";
  } else {
    if (state.running === null) icon = "installed; macOS did not say whether it is running";
    else icon = state.running ? "installed and running" : "installed, not running (hidden); `lahe menubar show` brings it back";
    if (state.lastError) {
      icon += "; the last rebuild failed at " + localTime(state.lastError.at) + ": " +
        clip(state.lastError.message.split("\n")[0] ?? "", 160) +
        ". The old app keeps running; the log is " + path.join(dir, LOG_FILE);
    }
  }
  const line = state.stopped
    ? "Lahe stopped by you at " + localTime(state.stopped.at) + " from the " + state.stopped.by +
      "; lahe commands will not start the helper until you click Start in the Lahe menu or run `lahe install`. The icon: " + icon
    : icon;
  return ["menu bar  " + line, ""];
}
