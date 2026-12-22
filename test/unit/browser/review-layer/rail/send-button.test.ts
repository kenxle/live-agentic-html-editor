/*
 * read-when: A test of what a Send button says, or when it can be pressed, fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  paintSendButton,
  paintSendButtons,
  paintSendForField,
  SEND_TIP_CSS,
  setSendTip
} from "../../../../../src/browser/review-layer/rail/send-button.ts";
import type { SendButton, SendButtons } from "../../../../../src/browser/review-layer/rail/send-button.ts";

export function domTypesFit(doc: Document, shadow: ShadowRoot, button: HTMLButtonElement, field: HTMLTextAreaElement): number[] {
  paintSendButton(button, true, "Reply");
  paintSendForField(button, field);
  return [paintSendButtons(doc, false), paintSendButtons(shadow, false), paintSendButtons(null, false)];
}

interface Counted extends SendButton {
  writes: number;
}

function fakeButton(): Counted {
  const attributes = new Map<string, string>();
  let text = "";
  let title = "";
  return {
    writes: 0,
    getAttribute: (name) => attributes.get(name) ?? null,
    setAttribute(name, value) {
      this.writes += 1;
      attributes.set(name, value);
    },
    removeAttribute(name) {
      if (attributes.delete(name)) this.writes += 1;
    },
    get textContent() {
      return text;
    },
    set textContent(value: string | null) {
      this.writes += 1;
      text = value ?? "";
    },
    get title() {
      return title;
    },
    set title(value: string) {
      this.writes += 1;
      title = value;
    }
  };
}

function under(...buttons: SendButton[]): SendButtons {
  return { querySelectorAll: () => buttons };
}

test("a button not held says its own label, with the send key as its tip", () => {
  const button = fakeButton();
  button.title = "a native tip";
  paintSendButton(button, false);
  assert.equal(button.textContent, "Send");
  assert.equal(button.title, "");
  assert.equal(button.getAttribute("data-lahe-send"), "");
  assert.equal(button.getAttribute("data-lahe-tip"), "Enter");
  assert.equal(button.getAttribute("aria-description"), "Enter");
  assert.equal(button.getAttribute("data-lahe-held"), null);
});

test("turning Hold on and off relabels the button", () => {
  const button = fakeButton();
  paintSendButton(button, false, "Reply");
  assert.equal(paintSendButtons(under(button), true), 1);
  assert.equal(button.textContent, "Send to queue");
  assert.equal(button.getAttribute("data-lahe-held"), "true");
  assert.equal(button.getAttribute("data-lahe-tip"), "Messages are being held until you release them to the agent in a batch.");
  assert.equal(button.getAttribute("aria-description"), button.getAttribute("data-lahe-tip"));
  paintSendButtons(under(button), false);
  assert.equal(button.textContent, "Reply");
  assert.equal(button.getAttribute("data-lahe-held"), null);
});

test("painting a button that is already right writes nothing", () => {
  for (const held of [false, true]) {
    const button = fakeButton();
    paintSendButton(button, held, "Send");
    button.writes = 0;
    paintSendButtons(under(button), held);
    paintSendButton(button, held, "Send");
    assert.equal(button.writes, 0, "held " + String(held));
  }
});

test("a new label on an already painted button is applied", () => {
  const button = fakeButton();
  paintSendButton(button, false, "Send");
  paintSendButton(button, false, "Reply");
  assert.equal(button.textContent, "Reply");
});

test("every marked button is painted, and a missing button or root does nothing", () => {
  assert.equal(paintSendButtons(under(fakeButton(), fakeButton()), false), 2);
  assert.equal(paintSendButtons(null, false), 0);
  paintSendButton(null, true);
  paintSendButton(undefined, true);
});

test("the tip follows the send key, and a blank or non-text value changes nothing", () => {
  const button = fakeButton();
  assert.equal(setSendTip("Cmd-Enter"), "Cmd-Enter");
  assert.equal(setSendTip(""), "Cmd-Enter");
  paintSendButton(button, false);
  assert.equal(button.getAttribute("data-lahe-tip"), "Cmd-Enter");
  assert.equal(setSendTip("Enter"), "Enter");
});

test("the tip is drawn at once on hover", () => {
  assert.match(SEND_TIP_CSS, /^\[data-lahe-send\]\{position:relative\}\[data-lahe-send\]\[data-lahe-tip\]:hover::after\{content:attr\(data-lahe-tip\)/);
});

test("Send follows its field: off with no words or when told, never off while locked", () => {
  const button = (locked: boolean): { disabled: boolean; getAttribute: (name: string) => string | null } => ({
    disabled: false,
    getAttribute: (name) => (locked && name === "data-lahe-locked" ? "true" : null)
  });
  const free = button(false);
  paintSendForField(free, { value: "  " });
  assert.equal(free.disabled, true);
  paintSendForField(free, { value: "words" });
  assert.equal(free.disabled, false);
  paintSendForField(free, { value: "words" }, true);
  assert.equal(free.disabled, true);
  paintSendForField(free, null);
  assert.equal(free.disabled, true);
  const locked = button(true);
  locked.disabled = true;
  paintSendForField(locked, { value: "" }, true);
  assert.equal(locked.disabled, false);
  paintSendForField(null, { value: "x" });
});
