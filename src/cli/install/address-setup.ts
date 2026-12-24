/*
 * read-when: Changing how install sets up port 80 or .lahe, finds what an earlier install left, or takes it out.
 */

import fs from "node:fs";
import {
  FORWARD_RULE_PATH,
  hasMarker,
  LINUX_RESOLVER_PATH,
  RESOLVER_PATH,
  rootCommand
} from "../../server/system/admin-steps.ts";
import { runCommands } from "../../server/system/service-manager.ts";
import type { RunResult } from "../../server/system/service-manager.ts";
import { shown } from "./install-parts.ts";
import type { InstallParts } from "./install-parts.ts";

export interface AddressSetup {
  readonly port_80: boolean;
  readonly forward_rule: string | null;
  readonly port_80_reason: string | null;
  readonly lahe_names: boolean;
  readonly resolver: string | null;
  readonly name_server_port: number | null;
  readonly by_hand: boolean;
}
export interface Which {
  readonly resolver: boolean;
  readonly forward: boolean;
}

const FORWARD_NAME = "the port 80 forward";
const RESOLVER_NAME = "the .lahe setup";
const FORWARDS_TO = /-> 127\.0\.0\.1 port (\d+)$/m;
const ANSWERED_ON = /^port (\d+)$/m;

function textOf(file: string): string | null {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

function ours(file: string): string | null {
  const text = textOf(file);
  return text !== null && hasMarker(text) ? text : null;
}

function portIn(text: string | null, where: RegExp): number | null {
  const found = text === null ? null : where.exec(text);
  return found === null ? null : Number(found[1]);
}

export function rootFilesHere(parts: InstallParts): Which {
  if (parts.system !== "macos") return { resolver: false, forward: false };
  const { resolver, rule, daemon } = parts.rootPaths;
  return { resolver: ours(resolver) !== null, forward: ours(rule) !== null || ours(daemon) !== null };
}

export function namesOf(which: Which): readonly string[] {
  return [...(which.forward ? [FORWARD_NAME] : []), ...(which.resolver ? [RESOLVER_NAME] : [])];
}

function recorded(parts: InstallParts, key: keyof AddressSetup): unknown {
  return parts.record?.[key];
}

function textIn(parts: InstallParts, key: keyof AddressSetup): string | null {
  const value = recorded(parts, key);
  return typeof value === "string" && value !== "" ? value : null;
}

export function setUpBefore(parts: InstallParts): AddressSetup {
  const isMac = parts.system === "macos";
  const { resolver, rule, daemon } = parts.rootPaths;
  const answeredOn = isMac ? portIn(ours(resolver), ANSWERED_ON) : null;
  const forwards = isMac && ours(daemon) !== null && portIn(ours(rule), FORWARDS_TO) === parts.pagesPort;
  const port80 = recorded(parts, "port_80") === true || forwards;
  const names = recorded(parts, "lahe_names") === true || answeredOn !== null;
  const recordedPort = recorded(parts, "name_server_port");
  if (!isMac) {
    return {
      port_80: port80,
      forward_rule: null,
      port_80_reason: null,
      lahe_names: names,
      resolver: names ? LINUX_RESOLVER_PATH : null,
      name_server_port: names ? parts.nameServerPort : null,
      by_hand: port80 || names
    };
  }
  return {
    port_80: port80,
    forward_rule: port80 ? (textIn(parts, "forward_rule") ?? FORWARD_RULE_PATH) : null,
    port_80_reason: port80 ? null : textIn(parts, "port_80_reason"),
    lahe_names: names,
    resolver: names ? (textIn(parts, "resolver") ?? RESOLVER_PATH) : null,
    name_server_port: names ? (typeof recordedPort === "number" && recordedPort > 0 ? recordedPort : (answeredOn ?? parts.nameServerPort)) : null,
    by_hand: false
  };
}

function setUpByHand(parts: InstallParts): AddressSetup {
  const { port80, laheNames } = parts.args;
  const before = setUpBefore(parts);
  const names = laheNames || before.lahe_names;
  if (port80 || laheNames) {
    parts.streams.out(
      "lahe install: on " + (parts.system === "linux" ? "Linux" : "Windows") + " " +
        [...(port80 ? [FORWARD_NAME] : []), ...(laheNames ? [".lahe"] : [])].join(" and ") +
        " is set up by hand: follow docs/INSTALL.md. The helper checks it at start and every five minutes,\n" +
        "  and uses it only once the check passes.\n"
    );
  }
  return {
    ...before,
    port_80: port80 || before.port_80,
    lahe_names: names,
    resolver: names ? LINUX_RESOLVER_PATH : null,
    name_server_port: names ? parts.nameServerPort : null,
    by_hand: port80 || names || before.port_80
  };
}

export async function removeSetup(parts: InstallParts, which: Which): Promise<readonly string[]> {
  const { out, err } = parts.streams;
  const { resolver, rule, daemon } = parts.rootPaths;
  const asked = [...(which.resolver ? [resolver] : []), ...(which.forward ? [rule, daemon] : [])];
  const isOurs = (file: string): boolean => ours(file) !== null;
  for (const file of asked) {
    if (textOf(file) !== null && !isOurs(file)) out("lahe uninstall: " + file + " was not written by Lahe; left alone.\n");
  }
  const steps = [
    ...(which.resolver && isOurs(resolver) ? [{ script: "removeResolver", name: RESOLVER_NAME } as const] : []),
    ...(which.forward && (isOurs(rule) || isOurs(daemon)) ? [{ script: "removeForward", name: FORWARD_NAME } as const] : [])
  ];
  const failed: string[] = [];
  for (const { script, name } of steps) {
    out("lahe uninstall: your admin password removes Lahe's " + name.replace("the ", "") + ".\n");
    const done = await runCommands([rootCommand(script)], parts.runner);
    if (done.ok) continue;
    failed.push(name);
    err("lahe uninstall: that admin step failed (" + shown(done.failed) + ").\n");
  }
  if (steps.length > failed.length) out("  .lahe.localhost addresses keep working whenever the helper runs.\n");
  return failed;
}

export function sayLeft(parts: InstallParts, left: readonly string[]): void {
  if (left.length === 0) return;
  parts.streams.err(
    "lahe install: still in place, because removing it failed: " + left.join(", ") + ". Run `lahe uninstall` to try again.\n"
  );
}

async function adminStep(parts: InstallParts, step: "installForward" | "installResolver", port: number): Promise<RunResult> {
  const had = rootFilesHere(parts);
  parts.streams.out("lahe install: your admin password sets this up (one sudo call).\n");
  const ran = await runCommands([rootCommand(step, port)], parts.runner);
  if (ran.ok) return ran;
  const what = step === "installForward" ? "port-free addresses were" : ".lahe was";
  parts.streams.err("lahe install: " + what + " not set up (" + shown(ran.failed) + ").\n");
  const has = rootFilesHere(parts);
  sayLeft(
    parts,
    await removeSetup(parts, {
      resolver: step === "installResolver" && has.resolver && !had.resolver,
      forward: step === "installForward" && has.forward && !had.forward
    })
  );
  return ran;
}

async function forwardPort80(parts: InstallParts, before: AddressSetup): Promise<AddressSetup> {
  const { pagesPort, streams } = parts;
  const off = (reason: string): AddressSetup => ({ ...before, port_80: false, forward_rule: null, port_80_reason: reason });
  const holder = before.port_80 ? null : await parts.portHolder();
  if (holder !== null) {
    const reason = "port 80 is held by " + holder;
    streams.out("lahe install: port-free addresses skipped: " + reason + ". Addresses keep :" + String(pagesPort) + ".\n");
    return off(reason);
  }
  const ran = await adminStep(parts, "installForward", pagesPort);
  if (!ran.ok) return before.port_80 ? before : off("the admin step failed");
  streams.out("lahe install: port 80 forwards to " + String(pagesPort) + " on this computer, reloaded at boot.\n");
  return { ...before, port_80: true, forward_rule: FORWARD_RULE_PATH, port_80_reason: null };
}

async function answerLaheNames(parts: InstallParts, before: AddressSetup): Promise<AddressSetup> {
  const ran = await adminStep(parts, "installResolver", parts.nameServerPort);
  if (!ran.ok) return before;
  parts.streams.out("lahe install: .lahe lookups on this Mac go to the helper's name server.\n");
  return { ...before, lahe_names: true, resolver: RESOLVER_PATH, name_server_port: parts.nameServerPort };
}

export async function setUpAddresses(parts: InstallParts, stopped: () => Promise<boolean>): Promise<AddressSetup> {
  if (parts.system !== "macos") return setUpByHand(parts);
  let setup = setUpBefore(parts);
  if (parts.args.port80) setup = await forwardPort80(parts, setup);
  if (parts.args.laheNames && !(await stopped())) setup = await answerLaheNames(parts, setup);
  return setup;
}
