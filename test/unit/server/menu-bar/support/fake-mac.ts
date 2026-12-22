/*
 * read-when: Writing or debugging a TypeScript menu bar test that needs a pretend Mac.
 */

import fs from "node:fs";
import path from "node:path";
import type { CommandResult } from "../../../../../src/server/system/service-manager.ts";

export const XCRUN = "/usr/bin/xcrun";

export interface Job {
  loaded: boolean;
  running: boolean;
}

export interface FakeMac {
  readonly runner: (command: string, args: readonly string[]) => CommandResult;
  readonly calls: string[][];
  readonly jobs: Record<string, Job>;
  readonly job: (label: string) => Job;
}

export interface FakeMacOptions {
  readonly swiftc?: boolean;
  readonly compiles?: boolean;
}

export function fakeMac(options: FakeMacOptions = {}): FakeMac {
  const calls: string[][] = [];
  const jobs: Record<string, Job> = {};
  const job = (target: string): Job => {
    const label = path.basename(target);
    const held = jobs[label] ?? { loaded: false, running: false };
    jobs[label] = held;
    return held;
  };
  const xcrun = (args: readonly string[]): CommandResult => {
    if (args[0] === "--find") {
      return options.swiftc === false
        ? { status: 1, output: "xcrun: error: invalid active developer path" }
        : { status: 0, output: "/Library/Developer/CommandLineTools/usr/bin/swiftc\n" };
    }
    if (options.compiles === false) return { status: 1, output: "LaheMenuBar.swift:3:1: error: expected expression" };
    const out = args[args.indexOf("-o") + 1] ?? "";
    const sources = args.filter((arg) => arg.endsWith(".swift"));
    fs.writeFileSync(out, sources.map((source) => fs.readFileSync(source, "utf8")).join(""));
    return { status: 0, output: "" };
  };
  const launchctl = (args: readonly string[]): CommandResult => {
    const verb = args[0];
    if (verb === "bootstrap") {
      jobs[path.basename(args[2] ?? "", ".plist")] = { loaded: true, running: true };
      return { status: 0, output: "" };
    }
    const held = job(args[args.length - 1] ?? "");
    if (verb === "bootout") {
      const was = held.loaded;
      held.loaded = false;
      held.running = false;
      return was ? { status: 0, output: "" } : { status: 3, output: "Boot-out failed: 3: No such process" };
    }
    if (!held.loaded) return { status: 113, output: "Could not find service in domain for user gui: 501" };
    if (verb === "kickstart") held.running = true;
    if (verb === "print") {
      return { status: 0, output: "gui/501/x = {\n\tstate = " + (held.running ? "running" : "not running") + "\n}\n" };
    }
    return { status: 0, output: "" };
  };
  const runner = (command: string, args: readonly string[]): CommandResult => {
    calls.push([command, ...args]);
    if (command === XCRUN) return xcrun(args);
    if (command === "launchctl") return launchctl(args);
    return { status: 0, output: "" };
  };
  return { runner, calls, jobs, job: (label) => jobs[label] ?? { loaded: false, running: false } };
}

export function writeMenubarSources(clone: string, swift: string): void {
  const dir = path.join(clone, "macos", "menubar");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "LaheMenuBar.swift"), swift);
  fs.writeFileSync(path.join(dir, "Info.plist"), "<plist><dict><key>CFBundleExecutable</key><string>Lahe</string></dict></plist>\n");
  fs.writeFileSync(path.join(dir, "README.md"), "notes\n");
}
