/*
 * read-when: Changing what a Send button says or when it can be pressed.
 */

import { isLocked } from "./locked-controls.ts";

export interface SendButton {
  title: string;
  textContent: string | null;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}
export interface SendButtons {
  querySelectorAll(selector: string): Iterable<SendButton> & { readonly length: number };
}
export interface SendState {
  disabled: boolean;
  getAttribute(name: string): string | null;
}

const SEND_ATTR = "data-lahe-send";
const LABEL = "Send";
const HELD_LABEL = "Send to queue";
const HELD_TIP = "Messages are being held until you release them to the agent in a batch.";

export const SEND_TIP_CSS: string =
  "[" + SEND_ATTR + "]{position:relative}" +
  "[" + SEND_ATTR + "][data-lahe-tip]:hover::after{content:attr(data-lahe-tip);position:absolute;" +
  "right:0;bottom:calc(100% + 6px);width:max-content;max-width:220px;padding:7px 9px;border-radius:7px;background:#15171c;" +
  "color:#fff;font-size:11.5px;font-weight:500;line-height:1.4;text-align:left;white-space:normal;" +
  "letter-spacing:0;text-transform:none;box-shadow:0 6px 18px rgba(0,0,0,.25);z-index:10;pointer-events:none}";

let sendTip = "Enter";

export function setSendTip(words: string): string {
  if (typeof words === "string" && words) sendTip = words;
  return sendTip;
}

function setIfChanged(button: SendButton, name: string, value: string): void {
  if (button.getAttribute(name) !== value) button.setAttribute(name, value);
}

export function paintSendButton(button: SendButton | null | undefined, held: boolean, label?: string): void {
  if (!button) return;
  if (label) setIfChanged(button, "data-lahe-label", label);
  const own = button.getAttribute("data-lahe-label") || LABEL;
  setIfChanged(button, SEND_ATTR, "");
  if (button.title !== "") button.title = "";
  const tip = held ? HELD_TIP : sendTip;
  const text = held ? HELD_LABEL : own;
  if (held) setIfChanged(button, "data-lahe-held", "true");
  else if (button.getAttribute("data-lahe-held") !== null) button.removeAttribute("data-lahe-held");
  setIfChanged(button, "data-lahe-tip", tip);
  setIfChanged(button, "aria-description", tip);
  if (button.textContent !== text) button.textContent = text;
}

export function paintSendButtons(root: SendButtons | null, held: boolean): number {
  if (!root) return 0;
  const buttons = root.querySelectorAll("[" + SEND_ATTR + "]");
  for (const button of buttons) paintSendButton(button, held);
  return buttons.length;
}

export function paintSendForField(
  send: SendState | null | undefined,
  field: { readonly value: string } | null | undefined,
  off?: boolean
): void {
  if (!send) return;
  send.disabled = !isLocked(send) && (off === true || !field?.value.trim());
}
