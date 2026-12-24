/*
 * read-when: Changing what lahe install and lahe uninstall check before they touch anything, or a seam their tests use.
 */

import childProcess from "node:child_process";
import net from "node:net";
import os from "node:os";
import readline from "node:readline";
import { CLI_EXIT } from "../../contract/agent-commands.ts";
import { DEFAULT_HOST, DEFAULT_PORT } from "../../contract/helper-address.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { PAGES } from "../../contract/site-addresses.ts";
import { visible } from "../../server/store/helper-log.ts";
import { FORWARD_DAEMON_PATH, FORWARD_RULE_PATH, NAME_SERVER_PORT, RESOLVER_PATH } from "../../server/system/admin-steps.ts";
import { installedView, readInstall } from "../../server/system/install-record.ts";
import { describe, knownLabel, systemFor } from "../../server/system/login-item.ts";
import type { LoginItem, System } from "../../server/system/login-item.ts";
import type { CommandRunner } from "../../server/system/service-manager.ts";
import { BIN, CLONE } from "../server/clone.ts";
import { stateDirFrom } from "../server/command.ts";
import type { Streams } from "../server/command.ts";
import { accountsHere } from "./accounts.ts";

export interface InstallArgs {
  readonly port: number | null;
  readonly stateDir: string | null;
  readonly port80: boolean;
  readonly laheNames: boolean;
  readonly menuBar: boolean | null;
}
export interface InstallSeams {
  readonly isTTY?: boolean | undefined;
  readonly uid?: number | null | undefined;
  readonly platform?: NodeJS.Platform | undefined;
  readonly home?: string | undefined;
  readonly node?: string | undefined;
  readonly runner?: CommandRunner | undefined;
  readonly label?: string | undefined;
  readonly menubarLabel?: string | undefined;
  readonly clone?: string | undefined;
  readonly arch?: string | undefined;
  readonly ask?: ((question: string) => Promise<string>) | undefined;
  readonly canAsk?: boolean | undefined;
  readonly users?: ((platform: string) => readonly string[]) | undefined;
  readonly waitMs?: number | undefined;
  readonly noticeMs?: number | undefined;
  readonly wait?: ((ms: number) => Promise<void>) | undefined;
  readonly portHolder?: (() => Promise<string | null> | string | null) | undefined;
  readonly nameServerPort?: number | undefined;
  readonly pagesPort?: number | undefined;
  readonly rootPaths?: RootPaths | undefined;
}
export interface RootPaths {
  readonly resolver: string;
  readonly rule: string;
  readonly daemon: string;
}
type MayBeUnset = "runner" | "wait" | "menubarLabel" | "arch";
type Settled = {
  readonly [Key in Exclude<keyof InstallSeams, MayBeUnset | "label" | "uid" | "isTTY">]-?: NonNullable<InstallSeams[Key]>;
};
export interface InstallParts extends Settled, Pick<InstallSeams, MayBeUnset> {
  readonly streams: Streams;
  readonly uid: number | null;
  readonly system: System;
  readonly dir: string;
  readonly port: number;
  readonly args: InstallArgs;
  readonly record: JsonObject | null;
  readonly item: LoginItem;
}
export type InstallCommand = "install" | "uninstall";
export type Prepared = { readonly state: "go"; readonly parts: InstallParts } | { readonly state: "done"; readonly code: number };

export const INSTALL_WAIT_MS = 120000;

const INSTALL_NOTICE_MS = 15000;
const HOLDER_LOOK_MS = 1000;

export const USAGE: string = [
  "usage: lahe install [--menu-bar | --no-menu-bar] [--port-80] [--lahe-names] [--port <n>] [--state-dir <path>]",
  "       lahe uninstall [--port <n>] [--state-dir <path>]",
  "",
  "  install    start the helper at login and restart it if it stops, so a document's address",
  "             keeps working after a session closes, after idle time, and after a reboot.",
  "             Run it yourself in a terminal; an agent asks you to type `! lahe install`.",
  "  uninstall  remove that. `lahe review` goes back to starting the helper on demand.",
  "",
  "  --port-80     macOS: forward this computer's own port 80 to the pages port, so addresses",
  "                print without :" + String(PAGES.PORT) + ". One admin password. Skipped when something holds port 80.",
  "  --lahe-names  macOS: let every page also answer at <name>.lahe. One admin password.",
  "                On Linux and Windows these record a step you do by hand (docs/INSTALL.md), and the",
  "                helper checks it. .lahe is not available on Windows yet.",
  "                A later `lahe install` keeps whichever of these is already set up.",
  "  --menu-bar    macOS: add the Lahe icon to the menu bar, built here from the clone with Apple's",
  "                command line tools. Already installed? This adds only the icon.",
  "  --no-menu-bar macOS: no icon, and no question. Removes an icon already installed.",
  "                With neither, install asks once.",
  "",
  "  --port       the helper's port. Default " + String(DEFAULT_PORT) + ".",
  "  --state-dir  the state folder the login item pins. Default $LAHE_STATE_DIR, then",
  "               $XDG_STATE_HOME/lahe, then ~/.local/state/lahe."
].join("\n");

export function shown(text: string): string {
  return text.split("\n").map(visible).join("\n");
}

type ParsedInstall = InstallArgs | "help" | { readonly error: string };

function parse(argv: readonly string[]): ParsedInstall {
  let port: number | null = null;
  let stateDir: string | null = null;
  let port80 = false;
  let laheNames = false;
  let menuBar: boolean | null = null;
  for (let i = 0; i < argv.length; i += 1) {
    const option = argv[i];
    const value = argv[i + 1];
    if (option === "--help" || option === "-h") return "help";
    if (option === "--port" && value !== undefined) {
      port = Number(value);
      i += 1;
      if (!isPort(port)) return { error: "--port takes a port number" };
    } else if (option === "--state-dir" && value !== undefined) {
      stateDir = value;
      i += 1;
    } else if (option === "--port-80") port80 = true;
    else if (option === "--lahe-names") laheNames = true;
    else if (option === "--menu-bar" || option === "--no-menu-bar") {
      const wanted = option === "--menu-bar";
      if (menuBar === !wanted) return { error: "--menu-bar and --no-menu-bar answer the same question; pass one" };
      menuBar = wanted;
    } else return { error: "unknown or incomplete option " + JSON.stringify(option) };
  }
  return { port, stateDir, port80, laheNames, menuBar };
}

function askInTerminal(question: string): Promise<string> {
  return new Promise((resolve) => {
    const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
    let answer = "";
    prompt.on("close", () => {
      resolve(answer);
    });
    prompt.question(question, (given) => {
      answer = given;
      prompt.close();
    });
  });
}

function holderName(): string {
  try {
    const listed = childProcess.execFileSync("lsof", ["-nP", "-iTCP:80", "-sTCP:LISTEN", "-Fpc"], { encoding: "utf8" });
    const pid = /^p(\d+)$/m.exec(listed)?.[1];
    const command = /^c(.+)$/m.exec(listed)?.[1];
    if (command !== undefined) return visible(command) + (pid === undefined ? "" : " (pid " + pid + ")");
  } catch {
    return "a program";
  }
  return "a program";
}

function port80Holder(): Promise<string | null> {
  return new Promise((resolve) => {
    const socket = net.connect({ host: DEFAULT_HOST, port: 80 });
    const say = (holder: string | null): void => {
      socket.destroy();
      resolve(holder);
    };
    socket.setTimeout(HOLDER_LOOK_MS, () => {
      say(null);
    });
    socket.once("connect", () => {
      say(holderName());
    });
    socket.once("error", () => {
      say(null);
    });
  });
}

function isPort(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 65535;
}

function recordedLabel(record: JsonObject | null, system: System): string | undefined {
  const view = record === null ? null : installedView(record);
  if (view === null || view.system !== system || view.label === null || view.label === "") return undefined;
  try {
    return knownLabel(view.label);
  } catch {
    return undefined;
  }
}

function userName(): string {
  const domain = process.env["USERDOMAIN"] ?? "";
  return (domain === "" ? "" : domain + "\\") + (process.env["USERNAME"] || os.userInfo().username);
}

function itemFor(system: System, label: string | undefined, uid: number | null, place: Pick<InstallParts, "home" | "node" | "port" | "dir">): LoginItem {
  const program = { label, home: place.home, node: place.node, entry: BIN, port: place.port, stateDir: place.dir };
  switch (system) {
    case "macos":
      return describe({ ...program, system, uid: uid ?? 0 });
    case "linux":
      return describe({ ...program, system, configHome: process.env["XDG_CONFIG_HOME"] });
    case "windows":
      return describe({ ...program, system, user: userName() });
  }
}

export function prepare(command: InstallCommand, argv: readonly string[], streams: Streams, seams: InstallSeams): Prepared {
  const refuse = (why: string, code = 1): Prepared => {
    streams.err("lahe " + command + why + "\n");
    return { state: "done", code };
  };
  const args = parse(argv);
  if (args === "help") {
    streams.out(USAGE + "\n");
    return { state: "done", code: CLI_EXIT.OK };
  }
  if ("error" in args) return refuse(": " + args.error + "\n\n" + USAGE, CLI_EXIT.BAD_USAGE);
  if (!(seams.isTTY ?? (process.stdin.isTTY && process.stdout.isTTY))) {
    return refuse(
      " needs a terminal: it changes what starts when you log in, so a person runs it.\n" +
        "An agent asks the human to type `! lahe " + command + "`."
    );
  }
  const uid = seams.uid === undefined ? (process.getuid?.() ?? null) : seams.uid;
  if (uid === 0) return refuse(": refusing to run as root. Run it as the account that uses Lahe.");
  const platform = seams.platform ?? process.platform;
  const system = systemFor(platform);
  if (system === null) {
    return refuse(": there is no login item for " + platform + ". `lahe review` starts the helper on demand.");
  }
  const folder = stateDirFrom(args.stateDir);
  if (!folder.ok) return refuse(": " + folder.why);
  if (args.laheNames && system === "windows") {
    return refuse(
      ": .lahe is not available on Windows yet. Windows sends a name ending to a name server\n" +
        "  only on port 53, and Lahe's name server answers on port " + String(NAME_SERVER_PORT) + ". Nothing was changed.\n" +
        "  <name>.lahe.localhost addresses work on Windows with no setup."
    );
  }
  const { dir } = folder;
  const record = readInstall(dir);
  const recordedPort = command === "uninstall" && record !== null ? installedView(record).port : null;
  const place = {
    dir,
    home: seams.home ?? os.homedir(),
    node: seams.node ?? process.execPath,
    port: args.port ?? (isPort(recordedPort) ? recordedPort : DEFAULT_PORT)
  };
  let item: LoginItem;
  try {
    item = itemFor(system, seams.label ?? recordedLabel(record, system), uid, place);
  } catch (error) {
    return refuse(": " + (error instanceof Error ? error.message : String(error)));
  }
  const parts: InstallParts = {
    ...place,
    streams,
    uid,
    platform,
    system,
    args,
    record,
    item,
    runner: seams.runner,
    menubarLabel: seams.menubarLabel,
    clone: seams.clone ?? CLONE,
    arch: seams.arch,
    ask: seams.ask ?? askInTerminal,
    canAsk: seams.canAsk ?? process.stdin.isTTY,
    users: seams.users ?? accountsHere,
    waitMs: seams.waitMs ?? INSTALL_WAIT_MS,
    noticeMs: seams.noticeMs ?? INSTALL_NOTICE_MS,
    wait: seams.wait,
    portHolder: seams.portHolder ?? port80Holder,
    nameServerPort: seams.nameServerPort ?? NAME_SERVER_PORT,
    pagesPort: seams.pagesPort ?? PAGES.PORT,
    rootPaths: seams.rootPaths ?? { resolver: RESOLVER_PATH, rule: FORWARD_RULE_PATH, daemon: FORWARD_DAEMON_PATH }
  };
  return { state: "go", parts };
}
