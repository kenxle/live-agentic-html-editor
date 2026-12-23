/*
 * read-when: Changing what the rail says about a page that is drawn in a plain style.
 */

import { RENDER_NOTE_NAME } from "../../../contract/markers.ts";
import { maker } from "./elements.ts";

const NO_PANDOC = "Ask your agent to install pandoc to get the correct styles";

export function createRenderNote(doc: Document): HTMLElement {
  const node = maker(doc)("div", "render-note", NO_PANDOC);
  node.setAttribute("data-lahe-render-note", "true");
  node.hidden = doc.querySelector("meta[name='" + RENDER_NOTE_NAME + "']") === null;
  return node;
}
