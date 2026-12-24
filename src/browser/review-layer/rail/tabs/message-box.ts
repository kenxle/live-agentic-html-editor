/*
 * read-when: Words typed in a card's box are lost, or its Send is on or off wrongly.
 */

import { tolerateStorageQuota } from "../../../../contract/failures.ts";
import type { Failure } from "../../../../contract/failures.ts";
import { isSendEvent } from "../../../../domain/send-key.ts";
import type { SendKey } from "../../../../domain/send-key.ts";
import { setAttribute, setHidden } from "../elements.ts";
import { isLocked, isTypingKey, setLocked } from "../locked-controls.ts";
import { paintSendButton } from "../send-button.ts";
import type { MakeElement } from "../turn.ts";

export interface BoxLook {
  readonly section: string;
  readonly mark: "data-lahe-add" | "data-lahe-followup";
  readonly field: string;
  readonly fieldId: string;
  readonly rows: number;
  readonly actions: string;
  readonly button: string;
  readonly label: string;
  readonly placeholder: string;
}

export interface BoxPort {
  readonly readDraft: () => string;
  readonly writeDraft: (words: string) => void;
  readonly clearDraft: () => void;
  readonly onFailure: (failure: Failure) => void;
  readonly sendKey: () => SendKey;
  readonly isHeld: () => boolean;
  readonly isReadOnly: () => boolean;
  readonly nudge: () => void;
  readonly send: (words: string) => boolean;
}

export interface MessageBox {
  readonly node: HTMLElement;
  readonly field: HTMLTextAreaElement;
  show(shown: boolean): void;
  paint(): void;
  takeOver(from: HTMLTextAreaElement): void;
}

export const ADD_LOOK: BoxLook = {
  section: "lahe-rail-add",
  mark: "data-lahe-add",
  field: "",
  fieldId: "lahe-add-",
  rows: 1,
  actions: "lahe-rail-addacts",
  button: "lahe-rail-send",
  label: "Add another message to this comment",
  placeholder: "Add another message"
};

export const FOLLOW_UP_LOOK: BoxLook = {
  section: "lahe-followup",
  mark: "data-lahe-followup",
  field: "lahe-followup-input",
  fieldId: "lahe-followup-",
  rows: 3,
  actions: "cardacts",
  button: "cardact",
  label: "Follow up",
  placeholder: "Add a new message"
};

function isField(node: Element): node is HTMLTextAreaElement {
  return node.tagName === "TEXTAREA";
}

function isFocused(field: HTMLTextAreaElement): boolean {
  const root = field.getRootNode();
  return "activeElement" in root && root.activeElement === field;
}

export function typingIn(card: HTMLElement | null, mark: BoxLook["mark"]): HTMLTextAreaElement | null {
  const field = card?.querySelector("[" + mark + "]")?.querySelector("textarea");
  return field && isFocused(field) ? field : null;
}

export function createMessageBox(make: MakeElement, id: string, look: BoxLook, port: BoxPort): MessageBox {
  const node = make("section", look.section);
  setAttribute(node, look.mark, id);
  node.hidden = true;
  const made = make("textarea", look.field);
  if (!isField(made)) throw new Error("createMessageBox: the maker answered no textarea");
  const field = made;
  field.id = look.fieldId + id;
  field.setAttribute("rows", String(look.rows));
  field.setAttribute("aria-label", look.label);
  field.setAttribute("placeholder", look.placeholder);
  field.value = port.readDraft();
  const send = make("button", look.button, "Send");
  send.setAttribute("type", "button");

  function paint(): void {
    const locked = port.isReadOnly();
    setLocked(field, locked);
    setLocked(send, locked);
    const answered = node.getAttribute("data-answered") === "true";
    setAttribute(field, "disabled", !locked && answered ? "" : null);
    setAttribute(send, "disabled", !isLocked(send) && (answered || !field.value.trim()) ? "" : null);
  }

  function durably(run: () => void): void {
    tolerateStorageQuota(run, port.onFailure);
  }

  function submit(): void {
    if (port.isReadOnly()) {
      port.nudge();
      return;
    }
    const words = field.value;
    if (!words.trim() || !port.send(words)) return;
    durably(port.clearDraft);
    field.value = "";
    paint();
  }

  field.addEventListener("input", () => {
    if (port.isReadOnly()) return;
    durably(() => {
      port.writeDraft(field.value);
    });
    paint();
  });
  field.addEventListener("keydown", (event) => {
    if (port.isReadOnly()) {
      if (isTypingKey(event)) port.nudge();
      return;
    }
    if (!isSendEvent(event, port.sendKey())) return;
    event.preventDefault();
    submit();
  });
  node.addEventListener("pointerdown", () => {
    if (port.isReadOnly()) port.nudge();
  });
  send.addEventListener("click", submit);
  paintSendButton(send, port.isHeld(), "Send");

  const actions = make("div", look.actions);
  actions.appendChild(send);
  node.appendChild(field);
  node.appendChild(actions);
  paint();

  return {
    node,
    field,
    paint,
    show: (shown) => {
      if (shown && node.hidden === true && !isFocused(field)) field.value = port.readDraft();
      setHidden(node, !shown);
      paintSendButton(send, port.isHeld());
      paint();
    },
    takeOver: (from) => {
      const { value, selectionStart, selectionEnd } = from;
      durably(() => {
        port.writeDraft(value);
      });
      field.value = value;
      field.focus();
      field.selectionStart = selectionStart;
      field.selectionEnd = selectionEnd;
      paint();
    }
  };
}
