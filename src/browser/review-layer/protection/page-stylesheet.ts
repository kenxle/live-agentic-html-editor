/*
 * read-when: Changing a rule Lahe adds to the reviewed page, or a mark has no color.
 */

import { EDIT_HOST_ATTR, markChrome } from "../../../contract/markers.ts";
import { NOT_BOLD_TAG, NOT_ITALIC_TAG } from "../../../domain/formatting.ts";
import { NAME } from "./highlight-names.ts";
import type { HighlightName } from "./highlight-names.ts";

export interface PageStylesheet {
  ensure: () => HTMLStyleElement | null;
  setPageRoom: (px: number) => number;
  pageRoom: () => number;
  remove: () => void;
}

const STYLE_ID = "lahe-highlight-styles";
const STYLE_ATTR = "data-lahe-highlight";

function wash(name: HighlightName, color: string, underline?: string): string {
  const lines = ["::highlight(" + name + ") {", "  background-color: " + color + ";"];
  if (underline) lines.push("  text-decoration: underline dashed " + underline + ";");
  lines.push("  color: inherit;", "}");
  return lines.join("\n");
}

export const PAGE_STYLE_TEXT: string = [
  "@media not print {",
  wash(NAME.COMMENT, "rgba(60, 86, 165, 0.15)"),
  wash(NAME.ACTIVE, "rgba(60, 86, 165, 0.26)"),
  wash(NAME.EMPHASIS, "rgba(60, 86, 165, 0.38)"),
  wash(NAME.CHANGED, "rgba(250, 204, 21, 0.55)"),
  wash(NAME.CHANGED_FADING, "rgba(250, 204, 21, 0.32)"),
  wash(NAME.CHANGED_FAINT, "rgba(250, 204, 21, 0.14)"),
  wash(NAME.PROBABLE, "rgba(60, 86, 165, 0.06)", "rgba(60, 86, 165, 0.7)"),
  "}",
  NOT_BOLD_TAG + " { font-weight: normal; }",
  NOT_ITALIC_TAG + " { font-style: normal; }",
  "[" + EDIT_HOST_ATTR + "]:focus, [" + EDIT_HOST_ATTR + "]:focus-visible { outline: none; }"
].join("\n");

export function createPageStylesheet(doc: Document | null): PageStylesheet {
  let node: HTMLStyleElement | null = null;
  let room: CSSRule | null = null;
  let roomPx = 0;

  const forgetRoom = (): void => {
    room = null;
    roomPx = 0;
  };

  const ensure = (): HTMLStyleElement | null => {
    if (!doc) return null;
    if (node?.isConnected) return node;
    forgetRoom();
    const existing = doc.querySelector<HTMLStyleElement>("#" + STYLE_ID);
    if (existing) {
      node = existing;
      return node;
    }
    const made = doc.createElement("style");
    made.id = STYLE_ID;
    made.setAttribute(STYLE_ATTR, "");
    markChrome(made);
    made.textContent = PAGE_STYLE_TEXT;
    (doc.querySelector("head") ?? doc.documentElement).append(made);
    node = made;
    return node;
  };

  const setHeight = (rule: CSSRule, px: number): void => {
    const inner = "cssRules" in rule && rule.cssRules instanceof CSSRuleList ? rule.cssRules[0] : undefined;
    if (inner instanceof CSSStyleRule) inner.style.height = String(px) + "px";
  };

  return {
    ensure,
    setPageRoom: (px) => {
      const want = Math.max(0, Math.round(px || 0));
      const sheet = ensure()?.sheet;
      if (!sheet) return 0;
      const rules = sheet.cssRules;
      const at = room ? Array.from(rules).indexOf(room) : -1;
      if (want === 0) {
        if (at !== -1) sheet.deleteRule(at);
        forgetRoom();
        return 0;
      }
      if (room && at !== -1) {
        setHeight(room, want);
      } else {
        const rule =
          '@media not print { :root::after { content: ""; display: block; height: ' +
          String(want) +
          "px; pointer-events: none; } }";
        room = rules[sheet.insertRule(rule, rules.length)] ?? null;
      }
      roomPx = want;
      return roomPx;
    },
    pageRoom: () => (node?.isConnected ? roomPx : 0),
    remove: () => {
      node?.remove();
      node = null;
      forgetRoom();
    }
  };
}
