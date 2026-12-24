/*
 * read-when: Changing the order in which lahe install does its work.
 */

import fs from "node:fs";
import { CLI_EXIT } from "../../contract/agent-commands.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { installPath } from "../../server/system/install-record.ts";
import { runCommands } from "../../server/system/service-manager.ts";
import { clearStopMarker } from "../../server/system/stop-hold.ts";
import { BIN } from "../server/clone.ts";
import type { Streams } from "../server/command.ts";
import { visible } from "../../server/store/helper-log.ts";
import { namesOf, removeSetup, setUpAddresses } from "./address-setup.ts";
import type { AddressSetup } from "./address-setup.ts";
import { addIcon, iconIsThere, iconStep, removeIcon, wantsIconOnly } from "./icon.ts";
import { prepare, shown } from "./install-parts.ts";
import type { InstallParts, InstallSeams } from "./install-parts.ts";
import { watchForInterruption } from "./interruption.ts";
import type { Interruption } from "./interruption.ts";
import {
  hasLoginItem,
  itemOfAnotherFolder,
  INSTALLING,
  loadAndWait,
  lookBefore,
  notOurs,
  putBack,
  removeFile,
  removeLoginItem,
  rollBack,
  serverNow,
  stopOurServer,
  UNINSTALLING
} from "./login-item-step.ts";
import type { Before } from "./login-item-step.ts";

const FAILED = 1;

function recordOf(parts: InstallParts, setup: AddressSetup): JsonObject {
  const menubar = parts.system === "macos" ? parts.record?.["menubar"] : null;
  return {
    system: parts.system,
    label: parts.item.label,
    login_item: parts.item.path,
    node: parts.node,
    clone: parts.clone,
    entry: BIN,
    port: parts.port,
    state_dir: parts.dir,
    pages_port: parts.pagesPort,
    lahe_names: setup.lahe_names,
    resolver: setup.resolver,
    name_server_port: setup.name_server_port,
    port_80: setup.port_80,
    forward_rule: setup.forward_rule,
    port_80_reason: setup.port_80_reason,
    by_hand: setup.by_hand,
    installed_at: new Date().toISOString(),
    ...(menubar ? { menubar } : {})
  };
}

function warnOfOthers(parts: InstallParts): void {
  const people = parts.users(parts.platform).length;
  if (people <= 1) return;
  parts.streams.out(
    "lahe install: note, " + String(people) + " people have accounts on this computer. With the helper always on,\n" +
      "  other accounts can reach its pages on this computer. Each page carries its review's key, so another\n" +
      "  account can open the pages and read and write every review, and what it writes reaches your agent.\n" +
      "  Websites cannot do this.\n"
  );
}

function sayInstalled(parts: InstallParts): void {
  parts.streams.out(
    [
      "lahe install: the helper now starts at login and restarts if it stops.",
      "  login item  " + parts.item.path,
      "  node        " + parts.node,
      "  clone       " + parts.clone,
      "  port        " + String(parts.port),
      "  state       " + parts.dir,
      "  The login item runs this Node and this clone. If either moves or is removed, run `lahe install` again.",
      "  Remove it with `lahe uninstall`.",
      ""
    ].join("\n")
  );
}

async function replaceItem(parts: InstallParts, before: Before, interruption: Interruption): Promise<boolean> {
  const { err } = parts.streams;
  const isUnloaded = hasLoginItem(parts);
  if (isUnloaded) await removeLoginItem(parts, INSTALLING);
  const halted = await stopOurServer(parts, INSTALLING, isUnloaded);
  if (halted.state !== "stopped") {
    err("lahe install: " + (halted.state === "failed" ? halted.why : notOurs(parts)) + "\n");
    await putBack(parts, before);
    return false;
  }
  const isStopped = (): Promise<boolean> => interruption.happened();
  const setup = (await isStopped()) ? null : await setUpAddresses(parts, isStopped);
  if (setup === null || (await isStopped())) {
    await putBack(parts, before);
    return false;
  }
  const loaded = await loadAndWait(parts, recordOf(parts, setup), isStopped);
  if (loaded.state === "up") return true;
  if (loaded.state === "failed") err("lahe install: " + loaded.why + "\n");
  if (loaded.state === "failed" && loaded.step === "start") await rollBack(parts, before);
  else await putBack(parts, before);
  return false;
}

export async function runInstall(argv: readonly string[], streams: Streams, seams: InstallSeams = {}): Promise<number> {
  const prepared = prepare("install", argv, streams, seams);
  if (prepared.state === "done") return prepared.code;
  const { parts } = prepared;
  const { out, err } = streams;
  if (parts.args.menuBar === true && parts.system !== "macos") {
    out("lahe install: the menu bar icon is macOS only; installing the rest.\n");
  }
  if (wantsIconOnly(parts)) return (await addIcon(parts)) ? CLI_EXIT.OK : FAILED;
  if (parts.system === "linux") {
    const bus = await runCommands([["systemctl", "--user", "show-environment"]], parts.runner);
    if (!bus.ok) {
      err(
        "lahe install: this machine has no user systemd to start the helper at login (" + shown(bus.failed) + ").\n" +
          "Nothing was installed. `lahe review` starts the helper on demand, as before.\n"
      );
      return FAILED;
    }
  }
  warnOfOthers(parts);

  const server = await serverNow(parts);
  if (server.state === "failed") {
    err("lahe install: " + server.why + "\n");
    return FAILED;
  }
  const interruption = watchForInterruption(() => {
    err("lahe install: stopped half way. Putting back what was there before.\n");
  });
  try {
    if (!(await replaceItem(parts, await lookBefore(parts, server.port), interruption))) return FAILED;
  } finally {
    interruption.end();
  }
  sayInstalled(parts);
  await iconStep(parts);
  return CLI_EXIT.OK;
}

function sayUndoByHand(parts: InstallParts): void {
  const { record, streams } = parts;
  if (record === null || !record["by_hand"]) return;
  const undo = namesOf({ forward: Boolean(record["port_80"]), resolver: Boolean(record["lahe_names"]) });
  if (undo.length > 0) streams.out("lahe uninstall: undo " + undo.join(" and ") + " by hand, as docs/INSTALL.md describes.\n");
}

async function leaveToOther(parts: InstallParts, other: string): Promise<number> {
  const { dir, item, record, streams } = parts;
  streams.out(
    "lahe uninstall: the login item " + item.path + " starts the helper of another state folder; left alone.\n" +
      "  `lahe uninstall --state-dir " + visible(other) + "` removes it.\n"
  );
  const hadIcon = iconIsThere(parts);
  const icon = hadIcon ? await removeIcon(parts) : null;
  const leftRecord = removeFile(installPath(dir));
  const left = [...(icon === null ? [] : [icon]), ...(leftRecord === null ? [] : [leftRecord])];
  if (left.length > 0) {
    streams.err("lahe uninstall: still in place, because removing it failed: " + left.join(", ") + ". Run `lahe uninstall` to try again.\n");
    return FAILED;
  }
  streams.out(
    record === null && !hadIcon
      ? "lahe uninstall: nothing to uninstall for " + dir + ".\n"
      : "lahe uninstall: what " + dir + " still said of an install is removed.\n"
  );
  return CLI_EXIT.OK;
}

export async function runUninstall(argv: readonly string[], streams: Streams, seams: InstallSeams = {}): Promise<number> {
  const prepared = prepare("uninstall", argv, streams, seams);
  if (prepared.state === "done") return prepared.code;
  const { parts } = prepared;
  const { dir, item, record, system } = parts;
  const { out, err } = streams;
  const other = itemOfAnotherFolder(parts);
  if (other !== null) return leaveToOther(parts, other);
  const left = system === "macos" ? [...(await removeSetup(parts, { resolver: true, forward: true }))] : [];

  sayUndoByHand(parts);
  const hadIcon = iconIsThere(parts);
  const icon = hadIcon ? await removeIcon(parts) : null;
  if (icon !== null) left.push(icon);
  else if (hadIcon) out("lahe uninstall: the menu bar icon is removed.\n");
  try {
    clearStopMarker(dir);
  } catch (error) {
    left.push("the menu's Stop (" + (error instanceof Error ? error.message : String(error)) + ")");
  }

  const isInstalled = record !== null || fs.existsSync(item.path);
  let managerSaid = "";
  if (isInstalled) {
    const removed = await removeLoginItem(parts, UNINSTALLING);
    if (!removed.unloaded.ok) managerSaid = "  (the service manager said: " + shown(removed.unloaded.failed) + ")\n";
    if (removed.left !== null) left.push(removed.left);
    const halted = await stopOurServer(parts, UNINSTALLING, true);
    if (halted.state === "failed") err("lahe uninstall: " + halted.why + "\n");
    const recordLeft = removeFile(installPath(dir));
    if (recordLeft !== null) left.push(recordLeft);
  } else if (!hadIcon && left.length === 0) out("lahe uninstall: nothing to uninstall for " + dir + ".\n");

  if (left.length > 0) {
    err("lahe uninstall: still in place, because removing it failed: " + left.join(", ") + ". Run `lahe uninstall` to try again.\n" + managerSaid);
    return FAILED;
  }
  if (isInstalled) {
    out("lahe uninstall: the helper no longer starts at login. `lahe review` starts it on demand, as before.\n" + managerSaid);
  }
  return CLI_EXIT.OK;
}
