/*
 * read-when: A change to the page is missed by the anchor engine or a guess, or one that cannot matter makes either work again.
 */

import { CHOICE_MARKUP } from "../../../contract/choice.ts";
import { AUTHOR_REGION_ATTR, STAMP_ATTR, TOOL_ATTR, isToolAttrName } from "../../../contract/markers.ts";
import type { TextSourceNode } from "../../../domain/block-text.ts";
import type { PageElement } from "./page-element.ts";
import { SIGNATURE_ATTRIBUTES } from "./signature.ts";

export interface NodeAbove {
  readonly parentNode?: NodeAbove | null;
}
export interface ChangedNode extends TextSourceNode, NodeAbove {
  readonly parentElement: PageElement | null;
}
export interface PageChange {
  readonly type: string;
  readonly attributeName: string | null;
  readonly target: ChangedNode;
  readonly addedNodes: ArrayLike<ChangedNode>;
  readonly removedNodes: ArrayLike<ChangedNode>;
}
export type AttributeUse = "role" | "name" | "class" | "signature" | "drawing" | "none";

const ELEMENT_NODE = 1;
const NAMES: ReadonlySet<string> = new Set<string>([STAMP_ATTR, AUTHOR_REGION_ATTR, CHOICE_MARKUP.NAME_ATTR]);
const SIGNATURES: ReadonlySet<string> = new Set<string>(SIGNATURE_ATTRIBUTES);
const LOOKS: ReadonlySet<string> = new Set<string>(["class", "id", AUTHOR_REGION_ATTR, TOOL_ATTR]);

export function isElementNode(node: TextSourceNode): node is PageElement {
  return node.nodeType === ELEMENT_NODE;
}

export function isSvg(node: TextSourceNode): boolean {
  return node.tagName?.toLowerCase() === "svg";
}

function isInsideSvg(node: ChangedNode): boolean {
  if (isSvg(node)) return true;
  for (let at = node.parentElement; at; at = at.parentElement) if (isSvg(at)) return true;
  return false;
}

export function useOfAttribute(name: string, target: ChangedNode): AttributeUse {
  if (name === TOOL_ATTR) return "role";
  if (NAMES.has(name)) return "name";
  if (isToolAttrName(name)) return "none";
  if (isInsideSvg(target)) return "drawing";
  if (name === "class") return "class";
  return SIGNATURES.has(name) ? "signature" : "none";
}

export function countsAsChange({ type, attributeName, target }: Pick<PageChange, "type" | "attributeName" | "target">): boolean {
  return type !== "attributes" || attributeName === null || useOfAttribute(attributeName, target) !== "none";
}

export function countsForAGuess({ type, attributeName }: Pick<PageChange, "type" | "attributeName">): boolean {
  return type !== "attributes" || attributeName === null || LOOKS.has(attributeName);
}
