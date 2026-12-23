/*
 * read-when: An image, icon or other element with no words is not found again.
 */

import { blockTextFromNode } from "../../../domain/block-text.ts";
import { embeddedName } from "../../../domain/embedded-value.ts";
import { normalizeText } from "../../../domain/text.ts";
import { describedIn, drawnText, hasContent, svgMarkup } from "./element-markup.ts";
import { tagOf } from "./page-element.ts";
import type { PageElement } from "./page-element.ts";

export type SignatureSpelling = "embedded" | "raw";

const IMAGE_ATTRIBUTES = ["src", "alt", "srcset"] as const;
const OTHER_ATTRIBUTES = ["aria-label", "id", "href", "value"] as const;
export const SIGNATURE_ATTRIBUTES: readonly string[] = [...IMAGE_ATTRIBUTES, ...OTHER_ATTRIBUTES];
const WHOLE_DATA_VALUE = /=\s*data:/i;
const NAMED_DATA_VALUE = /=embedded:/;

export function signatureOfElement(element: PageElement, spelling: SignatureSpelling): string {
  const tag = tagOf(element);
  const parts: string[] = [];
  let said = false;
  for (const name of tag === "img" ? IMAGE_ATTRIBUTES : OTHER_ATTRIBUTES) {
    const value = normalizeText(element.getAttribute(name) ?? "");
    if (value !== "") said = true;
    parts.push(name + "=" + (spelling === "raw" ? value : embeddedName(value)));
  }
  if (tag === "svg") {
    for (const described of ["title", "desc"] as const) {
      const text = describedIn(element, described);
      if (text !== "") said = true;
      parts.push(described + "=" + text);
    }
    const drawn = drawnText(element);
    if (drawn !== "") said = true;
    parts.push("text=" + (said ? normalizeText(blockTextFromNode(element)) : ""));
    if (!said && hasContent(element)) {
      parts.push("drawing=" + embeddedName("data:image/svg+xml," + svgMarkup(element, "canonical")));
      said = true;
    }
  }
  return said ? tag + "|" + parts.join("|") : "";
}

export function spellingOf(signature: string): SignatureSpelling {
  return WHOLE_DATA_VALUE.test(signature) && !NAMED_DATA_VALUE.test(signature) ? "raw" : "embedded";
}
