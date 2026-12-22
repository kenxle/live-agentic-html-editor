/*
 * read-when: Writing a test under test/unit/server/rendering/ that needs pandoc to be slow, held, failing or counted.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const MARK = "<!--drawn by the stand-in pandoc-->";
export const SKIP: string | false = process.platform === "win32" ? "the stand-in pandoc is a shell script" : false;

const EXTENSIONS: readonly string[] = [
  "+fenced_divs",
  "+gfm_auto_identifiers",
  "+yaml_metadata_block",
  "+tex_math_dollars",
  "+tex_math_gfm"
];

export interface StandInOptions {
  readonly holdProbe?: boolean;
  readonly version?: string;
  readonly extensions?: readonly string[];
  readonly render?: readonly string[];
}

export interface StandIn {
  readonly script: string;
  readonly root: string;
  readonly probes: () => number;
  readonly starts: () => number;
  readonly most: () => number;
  readonly pids: () => number[];
  readonly open: () => void;
  readonly openProbe: () => void;
}

const roots: string[] = [];
process.on("exit", () => {
  for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
});

export function standInPandoc(options: StandInOptions = {}): StandIn {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-stand-in-pandoc-"));
  roots.push(root);
  const at = (name: string): string => path.join(root, name);
  const quoted = (name: string): string => JSON.stringify(at(name));
  const waitFor = (name: string): string =>
    "while [ ! -e " + quoted(name) + " ]; do [ -d " + JSON.stringify(root) + " ] || exit 1; sleep 0.05; done";
  const draw = [
    "body=$(cat)",
    'case "$body" in *HOLD*) ' + waitFor("open") + " ;; esac",
    "printf '%s\\n' '" + MARK + "'",
    "printf '%s\\n' \"$body\" | sed -n 's/^\\([^#:].*\\)$/<p>\\1<\\/p>/p'"
  ];
  const script = [
    "#!/bin/sh",
    'case "$1" in',
    "  --version)",
    "    echo probe >> " + quoted("log"),
    options.holdProbe === true ? "    " + waitFor("probe-open") : "    :",
    "    echo 'pandoc " + (options.version ?? "3.9.0.2") + "'; exit 0 ;;",
    "  --list-extensions=gfm) printf '%s\\n' " + (options.extensions ?? EXTENSIONS).join(" ") + "; exit 0 ;;",
    "esac",
    "echo start >> " + quoted("log"),
    "echo $$ >> " + quoted("pids"),
    ...(options.render ?? draw),
    "echo end >> " + quoted("log")
  ];
  fs.writeFileSync(at("pandoc"), script.join("\n") + "\n");
  fs.chmodSync(at("pandoc"), 0o755);
  const lines = (name: string): string[] =>
    fs.existsSync(at(name)) ? fs.readFileSync(at(name), "utf8").split("\n").filter(Boolean) : [];
  const count = (word: string): number => lines("log").filter((line) => line === word).length;
  return {
    script: at("pandoc"),
    root,
    probes: () => count("probe"),
    starts: () => count("start"),
    most: () => {
      let running = 0;
      let most = 0;
      for (const line of lines("log")) {
        if (line === "start") running += 1;
        if (line === "end") running -= 1;
        most = Math.max(most, running);
      }
      return most;
    },
    pids: () => lines("pids").map(Number),
    open: () => {
      fs.writeFileSync(at("open"), "");
    },
    openProbe: () => {
      fs.writeFileSync(at("probe-open"), "");
    }
  };
}

export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export async function until(condition: () => boolean): Promise<void> {
  const deadline = Date.now() + 60000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error("the condition never came true");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
