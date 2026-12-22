/*
 * read-when: Changing how an element or an svg is written out as markup for a record.
 */

import { isToolAttrName, isToolNode } from "../../../contract/markers.ts";
import { SUBJECT_SRC_REF } from "../../../contract/record.ts";
import { blockTextFromNode } from "../../../domain/block-text.ts";
import type { TextSourceNode } from "../../../domain/block-text.ts";
import { isEmbeddedValue } from "../../../domain/embedded-value.ts";
import { escapeAttrValue } from "../../../domain/html-syntax.ts";
import { normalizeText } from "../../../domain/text.ts";
import { tagOf } from "./page-element.ts";
import type { PageElement } from "./page-element.ts";

export type SourceStyle = "whole" | "pointer";
export type SvgStyle = "as_written" | "canonical";

const MEDIA_TAGS: ReadonlySet<string> = new Set(["video", "audio", "picture"]);
const EXCLUDED_FROM_SVG: ReadonlySet<string> = new Set(["script", "foreignobject"]);
const ELEMENT_NODE = 1;
const TEXT_NODE = 3;
const CDATA_NODE = 4;

function writtenTag(element: PageElement, name: string, source: SourceStyle, sorted: boolean): string {
  const attributes = Array.from(element.attributes).filter((attribute) => !isToolAttrName(attribute.name));
  if (sorted) attributes.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const written = attributes.map((attribute) => {
    const value =
      source === "pointer" && attribute.name === "src" && isEmbeddedValue(attribute.value) ? SUBJECT_SRC_REF : attribute.value;
    return " " + attribute.name + '="' + escapeAttrValue(value) + '"';
  });
  return "<" + name + written.join("") + ">";
}

export function openingTag(element: PageElement, source: SourceStyle): string {
  return writtenTag(element, tagOf(element), source, false);
}

function isExcludedNode(node: TextSourceNode): boolean {
  return EXCLUDED_FROM_SVG.has(node.tagName?.toLowerCase() ?? "") || isToolNode(node);
}

export function isExcludedFromSvg(element: PageElement): boolean {
  return isExcludedNode(element);
}

export function drawnText(svg: PageElement): string {
  return normalizeText(blockTextFromNode(svg, { skip: isExcludedNode }));
}

function svgBody(svg: PageElement, style: SvgStyle): string {
  const elements = Array.from(svg.children);
  let out = "";
  let at = 0;
  for (const node of Array.from(svg.childNodes)) {
    if (node.nodeType === ELEMENT_NODE) {
      const child = elements[at];
      at += 1;
      if (child) out += svgMarkup(child, style);
    } else if (node.nodeType === TEXT_NODE || node.nodeType === CDATA_NODE) {
      const value = node.nodeValue ?? "";
      if (style === "as_written" || value.trim() !== "") out += escapeAttrValue(value);
    }
  }
  return out;
}

export function svgMarkup(svg: PageElement, style: SvgStyle): string {
  if (isExcludedFromSvg(svg)) return "";
  const name = svg.localName || tagOf(svg);
  return writtenTag(svg, name, "whole", style === "canonical") + svgBody(svg, style) + "</" + name + ">";
}

export function hasContent(svg: PageElement): boolean {
  return svgBody(svg, "canonical") !== "";
}

export function subjectMarkup(element: PageElement): string {
  if (tagOf(element) === "svg") return svgMarkup(element, "as_written");
  const sources = MEDIA_TAGS.has(tagOf(element))
    ? Array.from(element.children).filter((child) => tagOf(child) === "source")
    : [];
  return openingTag(element, "pointer") + sources.map((source) => openingTag(source, "whole")).join("");
}

function firstDescendant(element: PageElement, tag: string): PageElement | null {
  for (const child of Array.from(element.children)) {
    if (isExcludedFromSvg(child)) continue;
    if (tagOf(child) === tag) return child;
    const deeper = firstDescendant(child, tag);
    if (deeper) return deeper;
  }
  return null;
}

export function describedIn(svg: PageElement, tag: "title" | "desc"): string {
  const found = firstDescendant(svg, tag);
  return found ? normalizeText(blockTextFromNode(found)) : "";
}
