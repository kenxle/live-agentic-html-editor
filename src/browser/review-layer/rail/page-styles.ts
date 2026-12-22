/*
 * read-when: A previewed style loads but does not show, or the page flashes another style.
 */

import { markChrome } from "../../../contract/markers.ts";
import { RESERVED_ID } from "../../../contract/style-rules.ts";
import type { StyleId } from "../../../contract/style-rules.ts";
import { isHouseSheetHref, styleIdFromHref } from "./installed-styles.ts";
import type { DocumentStyleId } from "./installed-styles.ts";
import type { PageStyles, PreviewSheet } from "./style-preview.ts";

const HOUSE_ATTR = "data-lahe-doc-style";
const PREVIEW_ATTR = "data-lahe-style-preview";
const FOLLOWING = 4;

const isPreviewLink = (link: Element): boolean => link.hasAttribute(PREVIEW_ATTR);

function laterOf(first: Element, second: Element): Element {
  return (first.compareDocumentPosition(second) & FOLLOWING) === 0 ? first : second;
}

export function createPageStyles(doc: Document): PageStyles {
  const links = doc.getElementsByTagName("link");
  const styles = doc.getElementsByTagName("style");
  const linkOf = new WeakMap<PreviewSheet, HTMLLinkElement>();

  const sheetLinks = (): HTMLLinkElement[] =>
    Array.from(links).filter((link) => link.rel.toLowerCase().split(/\s+/).includes("stylesheet"));
  const previewLinks = (): HTMLLinkElement[] => sheetLinks().filter(isPreviewLink);
  const documentLinks = (): HTMLLinkElement[] =>
    sheetLinks().filter((link) => !isPreviewLink(link) && styleIdFromHref(link.getAttribute("href")) !== null);

  function houseElement(): Element | null {
    const inlined = Array.from(styles).find((style) => style.hasAttribute(HOUSE_ATTR)) ?? null;
    const linked = sheetLinks()
      .filter((link) => !isPreviewLink(link) && isHouseSheetHref(link.getAttribute("href")))
      .at(-1);
    if (inlined && linked) return laterOf(inlined, linked);
    return linked ?? inlined;
  }

  function documentStyle(): DocumentStyleId {
    const last = documentLinks().at(-1);
    return (last ? styleIdFromHref(last.getAttribute("href")) : null) ?? RESERVED_ID;
  }

  function setDocumentLinksDisabled(disabled: boolean): void {
    for (const link of documentLinks()) link.disabled = disabled;
  }

  function dropPreviewLinks(keep: HTMLLinkElement | null): void {
    for (const link of previewLinks()) if (link !== keep) link.remove();
  }

  function load(id: StyleId, answered: (loaded: boolean) => void): PreviewSheet {
    const link = doc.createElement("link");
    markChrome(link);
    link.setAttribute(PREVIEW_ATTR, id);
    link.rel = "stylesheet";
    link.href = "./.lahe-styles/" + id + "/style.css";
    let dropped = false;
    const sheet: PreviewSheet = {
      id,
      drop: () => {
        dropped = true;
        link.remove();
      }
    };
    link.addEventListener("load", () => {
      if (dropped) link.remove();
      else answered(true);
    });
    link.addEventListener("error", () => {
      link.remove();
      if (!dropped) answered(false);
    });
    let after = houseElement();
    for (const other of [...documentLinks(), ...previewLinks()]) if (after) after = laterOf(after, other);
    after?.after(link);
    linkOf.set(sheet, link);
    return sheet;
  }

  return {
    usesHouseStyle: () => houseElement() !== null,
    documentStyle,
    load,
    show: (sheet) => {
      setDocumentLinksDisabled(true);
      dropPreviewLinks(sheet ? (linkOf.get(sheet) ?? null) : null);
    },
    showDocument: () => {
      dropPreviewLinks(null);
      setDocumentLinksDisabled(false);
    },
    fontsReady: async () => {
      try {
        await doc.fonts.ready;
      } catch {
        return;
      }
    },
    marks: () => ({
      previewLinks: previewLinks().length,
      disabledDocumentLinks: documentLinks().filter((link) => link.disabled).length
    })
  };
}
