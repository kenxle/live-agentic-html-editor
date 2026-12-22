/*
read-when: Writing a test that needs pandoc to be slow, held, or counted.
*/

// A stand-in pandoc, set through LAHE_PANDOC. It answers the two version
// questions the way pandoc 3.9 does, and draws a paragraph per line.
//
// SLOWNESS IS A CONDITION, NEVER A WAIT. A render whose text holds the word
// HOLD does not finish until open() is called, and with { holdProbe: true }
// neither does --version until openProbe() is. Every call and every end is
// appended to a log, so a test can read how often it ran and how many ran at
// once. A shell script, so POSIX only.

"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const MARK = "<!--drawn by the stand-in pandoc-->";
const SKIP = process.platform === "win32" ? "the stand-in pandoc is a shell script" : false;

/** @param {{holdProbe?: boolean}} [options] */
function fakePandoc(options) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-fake-pandoc-"));
  const at = (name) => path.join(root, name);
  const quoted = (name) => JSON.stringify(at(name));
  const waitFor = (name) => "while [ ! -e " + quoted(name) + " ]; do sleep 0.05; done";
  fs.writeFileSync(at("pandoc"), [
    "#!/bin/sh",
    "case \"$1\" in",
    "  --version)",
    "    echo probe >> " + quoted("log"),
    options && options.holdProbe ? "    " + waitFor("probe-open") : "    :",
    "    echo 'pandoc 3.9.0.2'; exit 0 ;;",
    "  --list-extensions=gfm) printf '%s\\n' +fenced_divs +gfm_auto_identifiers +yaml_metadata_block +tex_math_dollars +tex_math_gfm; exit 0 ;;",
    "esac",
    "body=$(cat)",
    "echo start >> " + quoted("log"),
    "case \"$body\" in *HOLD*) " + waitFor("open") + " ;; esac",
    "printf '%s\\n' '" + MARK + "'",
    "printf '%s\\n' \"$body\" | sed -n 's/^\\([^#:].*\\)$/<p>\\1<\\/p>/p'",
    "echo end >> " + quoted("log")
  ].join("\n") + "\n");
  fs.chmodSync(at("pandoc"), 0o755);
  const log = () => (fs.existsSync(at("log")) ? fs.readFileSync(at("log"), "utf8").split("\n").filter(Boolean) : []);
  const count = (word) => log().filter((line) => line === word).length;
  return {
    script: at("pandoc"),
    probes: () => count("probe"),
    starts: () => count("start"),
    ends: () => count("end"),
    /** The most renders that were running at one moment. */
    most: () => {
      let running = 0;
      return log().reduce((most, line) => {
        if (line === "start") running += 1;
        if (line === "end") running -= 1;
        return Math.max(most, running);
      }, 0);
    },
    open: () => fs.writeFileSync(at("open"), ""),
    openProbe: () => fs.writeFileSync(at("probe-open"), "")
  };
}

module.exports = { fakePandoc, MARK, SKIP };
