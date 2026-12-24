/*
 * read-when: Changing how the login item is written on macOS, Linux or Windows, which labels are accepted, or when the helper does not restart after it stops.
 */

import fs from "node:fs";
import path from "node:path";

const SYSTEM_FOR_PLATFORM = { darwin: "macos", linux: "linux", win32: "windows" } as const;
export type System = (typeof SYSTEM_FOR_PLATFORM)[keyof typeof SYSTEM_FOR_PLATFORM];

declare const labelBrand: unique symbol;
export type Label = string & { readonly [labelBrand]: true };

export const LABEL = "lahe-helper";
export const MENUBAR_LABEL = "lahe-menubar";
export const LOG_FILE = "login-item.log";

const WINDOWS_XML_FILE = "login-item.xml";
const LABEL_SHAPE = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
const TEST_LABEL = /^lahe-(test|spike)(-[A-Za-z0-9_-]+)?$/;

const PROCESS_TYPE: readonly string[] = ["  <key>ProcessType</key>", "  <string>Interactive</string>"];

export type Command = readonly [program: string, ...args: string[]];
export type LaunchdDomain = `gui/${string}`;

export interface HelperProgram {
  readonly node: string;
  readonly entry: string;
  readonly port: number;
  readonly stateDir: string;
}

interface SpecBase extends HelperProgram {
  readonly home: string;
  readonly label?: string | undefined;
}

export type ItemSpec =
  | (SpecBase & { readonly system: "macos"; readonly uid: number })
  | (SpecBase & { readonly system: "linux"; readonly configHome?: string | null | undefined })
  | (SpecBase & { readonly system: "windows"; readonly user: string; readonly now?: Date | undefined });

interface ItemBase {
  readonly label: Label;
  readonly path: string;
  readonly contents: string;
  readonly load: readonly Command[];
  readonly start: readonly Command[];
  readonly unload: readonly Command[];
}

export type LoginItem =
  | (ItemBase & { readonly system: "macos"; readonly domain: LaunchdDomain })
  | (ItemBase & { readonly system: "linux" })
  | (ItemBase & { readonly system: "windows" });

export interface StartTarget {
  readonly system: string;
  readonly label: unknown;
  readonly uid?: number | undefined;
}

function isPlatform(platform: string): platform is keyof typeof SYSTEM_FOR_PLATFORM {
  return Object.hasOwn(SYSTEM_FOR_PLATFORM, platform);
}

export function systemFor(platform: string): System | null {
  return isPlatform(platform) ? SYSTEM_FOR_PLATFORM[platform] : null;
}

function isLabel(value: unknown): value is Label {
  return typeof value === "string" && LABEL_SHAPE.test(value);
}

export function parseLabel(value: unknown): Label {
  if (!isLabel(value)) throw new Error("not a login item label: " + JSON.stringify(value));
  return value;
}

export function knownLabel(value: unknown): Label {
  const label = parseLabel(value);
  if (label !== LABEL && label !== MENUBAR_LABEL && !TEST_LABEL.test(label)) {
    throw new Error(
      "install.json names " + JSON.stringify(label) + ", which is not a label lahe install writes; run `lahe install` again"
    );
  }
  return label;
}

export function helperArgs(program: HelperProgram): string[] {
  return [
    program.node,
    program.entry,
    "serve",
    "--always-on",
    "--port",
    String(program.port),
    "--state-dir",
    program.stateDir
  ];
}

function xmlEscape(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function systemdQuote(arg: string): string {
  return '"' + arg.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/%/g, "%%").replace(/\$/g, "$$$$") + '"';
}

export function windowsQuote(arg: string): string {
  if (arg !== "" && !/[\s"]/.test(arg)) return arg;
  let out = '"';
  let slashes = 0;
  for (const ch of arg) {
    if (ch === "\\") {
      slashes += 1;
      continue;
    }
    out += ch === '"' ? "\\".repeat(slashes * 2 + 1) + '"' : "\\".repeat(slashes) + ch;
    slashes = 0;
  }
  return out + "\\".repeat(slashes * 2) + '"';
}

export function plistText(
  label: Label,
  args: readonly string[],
  logPath: string,
  options: { readonly keepAliveOnCrash?: boolean | undefined } = {}
): string {
  const keepAlive =
    options.keepAliveOnCrash === true
      ? ["  <key>KeepAlive</key>", "  <dict>", "    <key>SuccessfulExit</key>", "    <false/>", "  </dict>"]
      : ["  <key>KeepAlive</key>", "  <true/>"];
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    "<dict>",
    "  <key>Label</key>",
    "  <string>" + xmlEscape(label) + "</string>",
    "  <key>ProgramArguments</key>",
    "  <array>",
    ...args.map((arg) => "    <string>" + xmlEscape(arg) + "</string>"),
    "  </array>",
    "  <key>RunAtLoad</key>",
    "  <true/>",
    ...keepAlive,
    ...PROCESS_TYPE,
    "  <key>StandardOutPath</key>",
    "  <string>" + xmlEscape(logPath) + "</string>",
    "  <key>StandardErrorPath</key>",
    "  <string>" + xmlEscape(logPath) + "</string>",
    "</dict>",
    "</plist>",
    ""
  ].join("\n");
}

function systemdUnit(args: readonly string[]): string {
  return [
    "[Unit]",
    "Description=Lahe helper: serves review pages at stable addresses",
    "",
    "[Service]",
    "ExecStart=" + args.map(systemdQuote).join(" "),
    "Restart=always",
    "RestartSec=2",
    "",
    "[Install]",
    "WantedBy=default.target",
    ""
  ].join("\n");
}

function taskXml(user: string, args: readonly string[], startBoundary: string): string {
  const argLine = ["--headless", ...args.map(windowsQuote)].join(" ");
  const who = xmlEscape(user);
  return [
    '<?xml version="1.0" encoding="UTF-16"?>',
    '<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">',
    "  <RegistrationInfo>",
    "    <Description>Lahe helper: serves review pages at stable addresses</Description>",
    "  </RegistrationInfo>",
    "  <Triggers>",
    "    <LogonTrigger>",
    "      <Enabled>true</Enabled>",
    "      <UserId>" + who + "</UserId>",
    "    </LogonTrigger>",
    "    <TimeTrigger>",
    "      <Repetition>",
    "        <Interval>PT1M</Interval>",
    "        <StopAtDurationEnd>false</StopAtDurationEnd>",
    "      </Repetition>",
    "      <StartBoundary>" + xmlEscape(startBoundary) + "</StartBoundary>",
    "      <Enabled>true</Enabled>",
    "    </TimeTrigger>",
    "  </Triggers>",
    "  <Principals>",
    '    <Principal id="Author">',
    "      <UserId>" + who + "</UserId>",
    "      <LogonType>InteractiveToken</LogonType>",
    "      <RunLevel>LeastPrivilege</RunLevel>",
    "    </Principal>",
    "  </Principals>",
    "  <Settings>",
    "    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>",
    "    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>",
    "    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>",
    "    <AllowHardTerminate>true</AllowHardTerminate>",
    "    <StartWhenAvailable>true</StartWhenAvailable>",
    "    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>",
    "    <IdleSettings>",
    "      <StopOnIdleEnd>false</StopOnIdleEnd>",
    "      <RestartOnIdle>false</RestartOnIdle>",
    "    </IdleSettings>",
    "    <AllowStartOnDemand>true</AllowStartOnDemand>",
    "    <Enabled>true</Enabled>",
    "    <Hidden>true</Hidden>",
    "    <RunOnlyIfIdle>false</RunOnlyIfIdle>",
    "    <WakeToRun>false</WakeToRun>",
    "    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>",
    "    <Priority>5</Priority>",
    "    <RestartOnFailure>",
    "      <Interval>PT1M</Interval>",
    "      <Count>999</Count>",
    "    </RestartOnFailure>",
    "  </Settings>",
    '  <Actions Context="Author">',
    "    <Exec>",
    "      <Command>conhost.exe</Command>",
    "      <Arguments>" + xmlEscape(argLine) + "</Arguments>",
    "    </Exec>",
    "  </Actions>",
    "</Task>",
    ""
  ].join("\n");
}

function startsFor(system: System, label: Label, uid: number | undefined): readonly Command[] {
  if (system === "macos") {
    return [["launchctl", "kickstart", "gui/" + String(uid ?? process.getuid?.()) + "/" + label]];
  }
  if (system === "linux") return [["systemctl", "--user", "start", label + ".service"]];
  return [["schtasks", "/Run", "/TN", label]];
}

export function startCommands(target: StartTarget): readonly Command[] {
  const label = knownLabel(target.label);
  const system = target.system;
  if (system !== "macos" && system !== "linux" && system !== "windows") {
    throw new Error("install.json names no system this clone knows: " + JSON.stringify(system));
  }
  return startsFor(system, label, target.uid);
}

function localStamp(at: Date): string {
  const pad = (n: number): string => String(n).padStart(2, "0");
  return (
    String(at.getFullYear()) +
    "-" +
    pad(at.getMonth() + 1) +
    "-" +
    pad(at.getDate()) +
    "T" +
    pad(at.getHours()) +
    ":" +
    pad(at.getMinutes()) +
    ":" +
    pad(at.getSeconds())
  );
}

export function describe(spec: ItemSpec): LoginItem {
  const label = parseLabel(spec.label === undefined || spec.label === "" ? LABEL : spec.label);
  const args = helperArgs(spec);
  if (spec.system === "macos") {
    const domain: LaunchdDomain = `gui/${String(spec.uid)}`;
    const file = path.join(spec.home, "Library", "LaunchAgents", label + ".plist");
    return {
      system: "macos",
      domain,
      label,
      path: file,
      contents: plistText(label, args, path.join(spec.stateDir, LOG_FILE)),
      load: [["launchctl", "bootstrap", domain, file]],
      start: startsFor("macos", label, spec.uid),
      unload: [["launchctl", "bootout", domain + "/" + label]]
    };
  }
  if (spec.system === "linux") {
    const unit = label + ".service";
    const configured = spec.configHome ?? "";
    const configHome = configured === "" ? path.join(spec.home, ".config") : configured;
    return {
      system: "linux",
      label,
      path: path.join(configHome, "systemd", "user", unit),
      contents: systemdUnit(args),
      load: [
        ["systemctl", "--user", "daemon-reload"],
        ["systemctl", "--user", "enable", "--now", unit]
      ],
      start: startsFor("linux", label, undefined),
      unload: [["systemctl", "--user", "disable", "--now", unit]]
    };
  }
  for (const arg of args) {
    if (arg.includes('"')) throw new Error("refusing a path with a quote character: " + arg);
  }
  const file = path.join(spec.stateDir, WINDOWS_XML_FILE);
  return {
    system: "windows",
    label,
    path: file,
    contents: taskXml(spec.user, args, localStamp(spec.now ?? new Date())),
    load: [
      ["schtasks", "/Create", "/TN", label, "/XML", file, "/F"],
      ["schtasks", "/Run", "/TN", label]
    ],
    start: startsFor("windows", label, undefined),
    unload: [
      ["schtasks", "/End", "/TN", label],
      ["schtasks", "/Delete", "/TN", label, "/F"]
    ]
  };
}

function xmlUnescape(text: string): string {
  return text.replace(/&quot;/g, '"').replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&amp;/g, "&");
}

export function stateDirIn(item: Pick<LoginItem, "system">, text: string): string | null {
  if (item.system === "macos") {
    const found = /<string>--state-dir<\/string>\s*<string>([^<]*)<\/string>/.exec(text)?.[1];
    return found === undefined ? null : xmlUnescape(found);
  }
  if (item.system === "linux") {
    const found = /"--state-dir" "((?:[^"\\]|\\.)*)"/.exec(text)?.[1];
    return found === undefined ? null : found.replace(/\\(.)|%(%)|\$(\$)/g, "$1$2$3");
  }
  return null;
}

export function isInstalledText(item: Pick<LoginItem, "contents">, text: string): boolean {
  return text === item.contents || text === item.contents.replace(PROCESS_TYPE.join("\n") + "\n", "");
}

export function writeItem(item: LoginItem): void {
  fs.mkdirSync(path.dirname(item.path), { recursive: true });
  const bytes = item.system === "windows" ? Buffer.from("\ufeff" + item.contents, "utf16le") : item.contents;
  fs.writeFileSync(item.path, bytes, { mode: 0o644 });
}
