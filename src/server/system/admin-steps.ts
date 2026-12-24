/*
 * read-when: Changing what `lahe install --port-80` or `--lahe-names` runs as root, or the files those steps write.
 */

import type { Command } from "./login-item.ts";

export const MARKER = "# lahe-managed";
export const RESOLVER_PATH = "/etc/resolver/lahe";
export const FORWARD_RULE_PATH = "/etc/pf.anchors/lahe";
const FORWARD_DAEMON_LABEL = "lahe-port80";
export const FORWARD_DAEMON_PATH: string = "/Library/LaunchDaemons/" + FORWARD_DAEMON_LABEL + ".plist";
export const NAME_SERVER_PORT = 7853;
export const LINUX_RESOLVER_PATH = "/etc/systemd/resolved.conf.d/lahe.conf";

const RESOLVER_LINES: readonly string[] = [
  MARKER + ": .lahe names, written by lahe install. lahe uninstall removes it.",
  "nameserver 127.0.0.1",
  "port %PORT%"
];
const RULE_LINES: readonly string[] = [
  MARKER + ": port-free addresses, written by lahe install. lahe uninstall removes it.",
  "rdr pass on lo0 inet proto tcp from any to 127.0.0.1 port 80 -> 127.0.0.1 port %PORT%",
  "rdr pass on lo0 inet6 proto tcp from any to ::1 port 80 -> ::1 port %PORT%"
];
const DAEMON_LINES: readonly string[] = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
  "<!-- " + MARKER + ": reloads the port-free forward at boot, written by lahe install. -->",
  '<plist version="1.0">',
  "<dict>",
  "  <key>Label</key>",
  "  <string>" + FORWARD_DAEMON_LABEL + "</string>",
  "  <key>ProgramArguments</key>",
  "  <array>",
  "    <string>/bin/sh</string>",
  "    <string>-c</string>",
  "    <string>/sbin/pfctl -E 2&gt;/dev/null; /sbin/pfctl -a com.apple/lahe -f " + FORWARD_RULE_PATH + "</string>",
  "  </array>",
  "  <key>RunAtLoad</key>",
  "  <true/>",
  "</dict>",
  "</plist>"
];

export type InstallStep = "installResolver" | "installForward";
export type RemoveStep = "removeResolver" | "removeForward";

export function hasMarker(text: string): boolean {
  return text.includes(MARKER);
}

function checkedPort(port: number): number {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("not a port number: " + JSON.stringify(port));
  }
  return port;
}

function fill(lines: readonly string[], port: number): string {
  return lines.map((line) => line.replace(/%PORT%/g, String(port))).join("\n") + "\n";
}

export function resolverText(port: number): string {
  return fill(RESOLVER_LINES, checkedPort(port));
}

export function forwardRuleText(pagesPort: number): string {
  return fill(RULE_LINES, checkedPort(pagesPort));
}

export function forwardDaemonText(): string {
  return fill(DAEMON_LINES, 0);
}

function shellPrinter(name: string, lines: readonly string[]): string {
  const body = lines.map((line) => {
    if (line.includes("'") || line.indexOf("%") !== line.indexOf("%PORT%")) {
      throw new Error("a root file line cannot hold a quote or a percent sign: " + line);
    }
    return line.includes("%PORT%")
      ? "  printf '" + line.replace(/%PORT%/g, "%s") + "\\n' \"$1\""
      : "  printf '%s\\n' '" + line + "'";
  });
  return [name + "() {", ...body, "}"].join("\n");
}

export const ROOT_TEXT_FUNCTIONS: string = [
  "lahe_port_ok() {",
  "  case \"$1\" in ''|*[!0-9]*|0*) return 1;; esac",
  '  [ "$1" -le 65535 ] 2>/dev/null',
  "}",
  shellPrinter("lahe_resolver_text", RESOLVER_LINES),
  shellPrinter("lahe_rule_text", RULE_LINES),
  shellPrinter("lahe_daemon_text", DAEMON_LINES)
].join("\n");

function notOurs(file: string): string {
  return (
    "if [ -e " +
    file +
    " ] && ! grep -qF '" +
    MARKER +
    "' " +
    file +
    '; then echo "' +
    file +
    ' was not written by Lahe; leaving it" >&2; exit 3; fi'
  );
}

function rootWrite(printer: string, target: string, withPort: boolean): readonly string[] {
  const temp = target + ".lahe-new";
  return [
    printer + (withPort ? ' "$1"' : "") + " > " + temp,
    "/usr/sbin/chown root:wheel " + temp,
    "/bin/chmod 0644 " + temp,
    "/bin/mv -f " + temp + " " + target
  ];
}

const ROOT_PATH = "PATH=/usr/bin:/bin:/usr/sbin:/sbin";

const CHECK_PORT = 'lahe_port_ok "$1" || { echo "lahe: not a port number" >&2; exit 2; }';

export const ROOT_SCRIPTS: {
  readonly installResolver: string;
  readonly removeResolver: string;
  readonly installForward: string;
  readonly removeForward: string;
} = {
  installResolver: [
    ROOT_PATH,
    "set -e",
    ROOT_TEXT_FUNCTIONS,
    CHECK_PORT,
    notOurs(RESOLVER_PATH),
    "umask 022",
    "/bin/mkdir -p /etc/resolver",
    ...rootWrite("lahe_resolver_text", RESOLVER_PATH, true)
  ].join("\n"),
  removeResolver:
    ROOT_PATH + "\nif [ -f " + RESOLVER_PATH + " ]; then grep -qF '" + MARKER + "' " + RESOLVER_PATH + " && rm -f " + RESOLVER_PATH + " || true; fi",
  installForward: [
    ROOT_PATH,
    "set -e",
    ROOT_TEXT_FUNCTIONS,
    CHECK_PORT,
    notOurs(FORWARD_RULE_PATH),
    notOurs(FORWARD_DAEMON_PATH),
    "umask 022",
    ...rootWrite("lahe_rule_text", FORWARD_RULE_PATH, true),
    ...rootWrite("lahe_daemon_text", FORWARD_DAEMON_PATH, false),
    "/bin/launchctl bootout system/" + FORWARD_DAEMON_LABEL + " 2>/dev/null || true",
    "/bin/launchctl bootstrap system " + FORWARD_DAEMON_PATH
  ].join("\n"),
  removeForward: [
    ROOT_PATH,
    "if [ -f " +
      FORWARD_DAEMON_PATH +
      " ] && grep -qF '" +
      MARKER +
      "' " +
      FORWARD_DAEMON_PATH +
      "; then /bin/launchctl bootout system/" +
      FORWARD_DAEMON_LABEL +
      " 2>/dev/null || true; rm -f " +
      FORWARD_DAEMON_PATH +
      "; fi",
    "if [ -f " +
      FORWARD_RULE_PATH +
      " ] && grep -qF '" +
      MARKER +
      "' " +
      FORWARD_RULE_PATH +
      "; then /sbin/pfctl -a com.apple/lahe -F all 2>/dev/null || true; rm -f " +
      FORWARD_RULE_PATH +
      "; fi"
  ].join("\n")
};

export function rootCommand(name: InstallStep, port: number): Command;
export function rootCommand(name: RemoveStep): Command;
export function rootCommand(name: InstallStep | RemoveStep, port?: number): Command {
  const command: Command = ["sudo", "/bin/sh", "-c", ROOT_SCRIPTS[name], "lahe"];
  return port === undefined ? command : [...command, String(checkedPort(port))];
}
