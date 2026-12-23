/*
 * read-when: Changing what the rail says about a page that is drawn in a plain style.
 */

import { RENDER_NOTE, RENDER_NOTE_NAME } from "../../../contract/markers.ts";
import { maker } from "./elements.ts";

const NO_PANDOC = "Ask your agent to install pandoc to get the correct styles";
const SLOW = "This page is in a plain style because the computer was busy. Lahe will draw it again by itself.";
const FAILED = "Pandoc could not draw this page, so some blocks show as plain text.";

export function renderNoteText(reason: string): string {
  if (reason === RENDER_NOTE.SLOW) return SLOW;
  return reason === RENDER_NOTE.FAILED ? FAILED : NO_PANDOC;
}

export function createRenderNote(doc: Document): HTMLElement {
  const mark = doc.querySelector("meta[name='" + RENDER_NOTE_NAME + "']");
  const node = maker(doc)("div", "render-note", renderNoteText(mark?.getAttribute("content") ?? ""));
  node.setAttribute("data-lahe-render-note", "true");
  node.hidden = mark === null;
  return node;
}
