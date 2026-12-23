/*
 * read-when: Typing in a long edit is slow, or a record holds old words.
 */

import { isInsideOverlay } from "../../../contract/markers.ts";
import type { RunBlock } from "../../../contract/record.ts";
import { isBlockTag, isDroppedSubtreeTag } from "../../../domain/html-syntax.ts";
import { inlineTagFor } from "../../../domain/run-blocks.ts";
import { blocksBytes } from "../../../domain/run-record.ts";
import type { OpenBlocks } from "./open-blocks.ts";
import { escaped, storedBlock, versionOfMarkup } from "./run-fields.ts";
import type { BlockVersion, Sitting, WrittenBlock } from "./run-fields.ts";
import type { EditSize } from "./size-limit.ts";
import type { StepBlock } from "./step-history.ts";

export interface SittingReader {
  read: () => Sitting;
  size: () => EditSize;
  markup: () => { readonly anchor: StepBlock | null; readonly blocks: readonly StepBlock[] };
}
interface Written {
  readonly stored: RunBlock | null;
  readonly bytes: number;
}

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;
const NOTHING: BlockVersion = { text: "", html: "" };

function isElement(node: Node): node is Element {
  return node.nodeType === ELEMENT_NODE;
}

function tagOf(element: Element): string {
  return element.tagName.toLowerCase();
}

function mapWords(node: Node, text: (data: string) => string, element: (child: Element, tag: string) => string): string {
  return [...node.childNodes]
    .map((child) => {
      if (child.nodeType === TEXT_NODE) return text(child.nodeValue ?? "");
      if (!isElement(child) || isInsideOverlay(child) || isDroppedSubtreeTag(tagOf(child))) return "";
      return element(child, tagOf(child));
    })
    .join("");
}

function inlineMarkup(node: Node): string {
  return mapWords(node, escaped, (child, tag) => {
    if (tag === "br") return "<br>";
    const kept = tag === "li" ? tag : inlineTagFor(tag);
    const inner = inlineMarkup(child);
    return kept === null ? inner : "<" + kept + ">" + inner + "</" + kept + ">";
  });
}

function wordsIn(node: Node): string {
  return mapWords(
    node,
    (data) => data.replace(/\s+/g, " "),
    (child, tag) => {
      if (tag === "br") return "\n";
      return isBlockTag(tag) ? "\n" + wordsIn(child) + "\n" : wordsIn(child);
    }
  );
}

export function versionOf(element: Pick<Element, "innerHTML">): BlockVersion {
  return versionOfMarkup(element.innerHTML);
}

export function writtenBlock(element: Element, moved: string | null): WrittenBlock {
  return { tag: tagOf(element), markup: inlineMarkup(element), words: wordsIn(element), moved };
}

export function hasWords(element: Pick<Element, "textContent">): boolean {
  return /[^\s\u200b]/.test(element.textContent);
}

export function createSittingReader(blocks: OpenBlocks, anchorTag: string): SittingReader {
  const markups = new WeakMap<Element, string>();
  const written = new WeakMap<Element, Written>();
  const versions = new WeakMap<Element, BlockVersion>();

  const forgetTouched = (): void => {
    for (const block of blocks.touched()) for (const kept of [markups, written, versions]) kept.delete(block);
    blocks.settle();
  };

  const markupOf = (element: Element): string => {
    const markup = markups.get(element) ?? element.innerHTML;
    markups.set(element, markup);
    return markup;
  };

  const anchorVersion = (): BlockVersion => {
    if (blocks.isContainer) return NOTHING;
    const anchor = blocks.anchor();
    const version = versions.get(anchor) ?? versionOfMarkup(markupOf(anchor));
    versions.set(anchor, version);
    return version;
  };

  const writtenOf = ({ element, moved }: { readonly element: Element; readonly moved: string | null }): Written => {
    const known = written.get(element);
    if (known) return known;
    const stored = storedBlock(writtenBlock(element, moved));
    const now = { stored, bytes: blocksBytes([stored]) };
    written.set(element, now);
    return now;
  };

  return {
    read: () => {
      forgetTouched();
      const tag = tagOf(blocks.anchor());
      return {
        anchor: anchorVersion(),
        anchorTagAfter: blocks.isContainer || tag === anchorTag ? null : tag,
        blocks: blocks.added().flatMap((block) => writtenOf(block).stored ?? []),
        placement: blocks.placement
      };
    },
    size: () => {
      forgetTouched();
      const kept = blocks.added().map(writtenOf).filter(({ stored }) => stored !== null);
      return {
        blocks: kept.length,
        bytes: kept.reduce((total, { bytes }) => total + bytes, 0),
        anchorBytes: blocksBytes([anchorVersion()])
      };
    },
    markup: () => {
      forgetTouched();
      const stepOf = (element: Element, moved: string | null): StepBlock => ({ tag: tagOf(element), html: markupOf(element), moved });
      return {
        anchor: blocks.isContainer ? null : stepOf(blocks.anchor(), null),
        blocks: blocks.added().map(({ element, moved }) => stepOf(element, moved))
      };
    }
  };
}
