/*
 * read-when: A card's note takes typing when it should not, or does not when it should.
 */

import { editableValue } from "./note-text.ts";

export interface CardNotes {
  attach: (id: string, node: HTMLElement) => void;
  detach: (id: string) => boolean;
  nodeOf: (id: string) => HTMLElement | null;
  setEnabled: (id: string, enabled: boolean) => void;
  setAllowed: (allowed: boolean) => void;
  isAllowed: () => boolean;
  relabel: () => void;
  detachAll: () => void;
}

interface Note {
  readonly node: HTMLElement;
  readonly stop: () => void;
  enabled: boolean;
}

export function createCardNotes(options: {
  readonly document: Document | null;
  readonly label: () => string;
  readonly isAnswered: (id: string) => boolean;
  readonly onFocus: (id: string, node: HTMLElement) => void;
  readonly onDetach: (id: string) => void;
}): CardNotes {
  const page = options.document;
  const editable = page ? editableValue(page) : "true";
  const notes = new Map<string, Note>();
  let allowed = false;

  const paint = (note: Note): void => {
    const wanted = allowed && note.enabled ? editable : "false";
    if (note.node.getAttribute("contenteditable") !== wanted) note.node.setAttribute("contenteditable", wanted);
  };

  const detach = (id: string): boolean => {
    const note = notes.get(id);
    if (!note) return false;
    notes.delete(id);
    note.stop();
    options.onDetach(id);
    return true;
  };

  return {
    attach: (id, node) => {
      if (!page) return;
      detach(id);
      node.setAttribute("data-lahe-note-editor", "");
      node.setAttribute("role", "textbox");
      node.setAttribute("aria-multiline", "true");
      node.setAttribute("aria-label", options.label());
      node.setAttribute("spellcheck", "false");
      const focused = (): void => {
        if (!options.isAnswered(id)) options.onFocus(id, node);
      };
      node.addEventListener("focus", focused);
      const note: Note = {
        node,
        stop: () => {
          node.removeEventListener("focus", focused);
        },
        enabled: true
      };
      notes.set(id, note);
      paint(note);
    },
    detach,
    nodeOf: (id) => notes.get(id)?.node ?? null,
    setEnabled: (id, enabled) => {
      const note = notes.get(id);
      if (!note) return;
      note.enabled = enabled;
      paint(note);
    },
    setAllowed: (next) => {
      allowed = next;
      for (const note of notes.values()) paint(note);
    },
    isAllowed: () => allowed,
    relabel: () => {
      for (const note of notes.values()) note.node.setAttribute("aria-label", options.label());
    },
    detachAll: () => {
      for (const id of [...notes.keys()]) detach(id);
    }
  };
}
