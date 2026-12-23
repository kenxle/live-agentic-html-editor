/*
 * read-when: Changing the house stylesheet, the fonts or the diagram script a page loads, or the diagram's colours.
 */

import fs from "node:fs";
import path from "node:path";

const VENDOR = path.join(import.meta.dirname, "..", "..", "..", "vendor");
const DOC_STYLE_DIR = path.join(VENDOR, "stclair-doc-style");
const DOC_STYLE_SOURCES: readonly string[] = ["system-tokens.css", "document.css", "lahe-markdown.css"].map((name) =>
  path.join(DOC_STYLE_DIR, name)
);
const TOKEN_IMPORT = /^\s*@import\s+url\(\s*["']system-tokens\.css["']\s*\)\s*;\s*$/m;

const MERMAID_THEME = {
  theme: "base",
  themeVariables: {
    fontFamily: "Hanken Grotesk, system-ui, sans-serif",
    primaryColor: "#e6effc",
    primaryBorderColor: "#0760c7",
    primaryTextColor: "#1f1e1a",
    secondaryColor: "#e7f1ed",
    secondaryBorderColor: "#637a63",
    secondaryTextColor: "#1f1e1a",
    tertiaryColor: "#f1ebfa",
    tertiaryBorderColor: "#46188c",
    tertiaryTextColor: "#1f1e1a",
    lineColor: "#55534b",
    textColor: "#1f1e1a",
    noteBkgColor: "#e7f1ed",
    noteBorderColor: "#637a63",
    noteTextColor: "#1f1e1a",
    clusterBkg: "#f7f7f5",
    clusterBorder: "#dcdad6",
    edgeLabelBackground: "#ffffff",
    actorBkg: "#e6effc",
    actorBorder: "#0760c7",
    actorTextColor: "#1f1e1a",
    signalColor: "#55534b",
    signalTextColor: "#1f1e1a",
    labelBoxBkgColor: "#e6effc",
    labelBoxBorderColor: "#0760c7",
    loopTextColor: "#1f1e1a",
    activationBkgColor: "#f1ebfa",
    activationBorderColor: "#46188c"
  }
};

export const MERMAID_ASSET = ".lahe-mermaid-11.16.1.js";
export const MERMAID_SOURCE: string = path.join(VENDOR, "mermaid", "mermaid.tiny.js");
export const MERMAID_INIT: string =
  "mermaid.initialize(" + JSON.stringify({ startOnLoad: true, securityLevel: "strict", ...MERMAID_THEME }) + ");";

export const DOC_STYLE_ASSET = ".lahe-doc-style.css";
export const DOC_STYLE_ATTR = "data-lahe-doc-style";

export const FONT_ASSET_DIR = ".lahe-fonts";
export const FONT_SOURCE_DIR: string = path.join(DOC_STYLE_DIR, "fonts");
export const FONT_ASSETS: readonly string[] = [
  "hanken-grotesk-variable.woff2",
  "jetbrains-mono-variable.woff2",
  "schibsted-grotesk-variable.woff2"
];

let cached: string | null = null;

export function styleSheet(): string {
  cached ??= DOC_STYLE_SOURCES.map((file) => fs.readFileSync(file, "utf8").replace(TOKEN_IMPORT, "")).join("\n");
  return cached;
}
