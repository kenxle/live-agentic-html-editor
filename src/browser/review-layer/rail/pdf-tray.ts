/*
 * read-when: Changing the PDF button.
 */

import { maker } from "./elements.ts";
import { PDF } from "./head-words.ts";
import { PDF_ICON } from "./icons.ts";
import type { PopoverGroup } from "./popover.ts";

export interface PdfTray {
  readonly node: HTMLElement;
  setEnabled(enabled: boolean): void;
}

export function createPdfTray(doc: Document, shadow: ShadowRoot, popovers: PopoverGroup, ask: () => void): PdfTray {
  const make = maker(doc);
  const node = make("div", "pdfwrap");
  const button = doc.createElement("button");
  button.className = "iconbtn pdfbtn";
  button.setAttribute("type", "button");
  button.setAttribute("aria-label", PDF.TITLE);
  button.setAttribute("aria-haspopup", "menu");
  button.setAttribute("aria-expanded", "false");
  button.title = PDF.TITLE;
  button.innerHTML = PDF_ICON;
  const tray = make("div", "menu");
  tray.setAttribute("role", "menu");
  tray.setAttribute("aria-label", PDF.TITLE);
  tray.hidden = true;
  const item = make("button", "menuitem", PDF.ITEM);
  item.setAttribute("type", "button");
  item.setAttribute("role", "menuitem");
  item.setAttribute("data-action", PDF.ACTION);
  tray.appendChild(item);
  node.appendChild(button);
  node.appendChild(tray);

  const popover = popovers.add({
    doc,
    shadow,
    owner: node,
    button,
    closesOnTab: true,
    show: () => {
      tray.hidden = false;
      button.setAttribute("aria-expanded", "true");
    },
    hide: (by) => {
      tray.hidden = true;
      button.setAttribute("aria-expanded", "false");
      if (by === "button" || by === "escape") button.focus();
    }
  });
  button.addEventListener("click", () => {
    if (popover.isOpen()) popover.close("button");
    else if (popover.open()) item.focus();
  });
  item.addEventListener("click", () => {
    popover.close("button");
    if (!button.disabled) ask();
  });

  return {
    node,
    setEnabled: (enabled) => {
      if (!enabled) popover.close("other");
      button.disabled = !enabled;
    }
  };
}
