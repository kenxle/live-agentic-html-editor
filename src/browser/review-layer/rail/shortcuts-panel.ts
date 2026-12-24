/*
 * read-when: Changing the shortcuts panel or the send key switch.
 */

import { panelLines } from "../../../domain/gesture-hints.ts";
import { SEND_KEY, sendKeyLabel } from "../../../domain/send-key.ts";
import type { SendKey } from "../../../domain/send-key.ts";
import { maker, setAttribute } from "./elements.ts";
import type { PopoverGroup } from "./popover.ts";
import { setSendTip } from "./send-button.ts";

export interface ShortcutsPanel {
  readonly node: HTMLElement;
  open(): void;
  draw(): void;
}

const LABEL = "Keyboard shortcuts";
const SEND_WITH = "Send a comment with";

export function createShortcutsPanel(
  doc: Document,
  shadow: ShadowRoot,
  popovers: PopoverGroup,
  menuButton: HTMLElement,
  key: { read(): SendKey; choose(key: SendKey): void }
): ShortcutsPanel {
  const make = maker(doc);
  const node = make("div", "stylepanel keyspanel");
  node.setAttribute("role", "group");
  node.setAttribute("aria-label", LABEL);
  node.setAttribute("data-shown", "closed");
  const head = make("div", "stylepanel__head");
  head.appendChild(make("div", "stylepanel__title", LABEL));
  const close = make("button", "endpanel__no", "Close");
  close.setAttribute("type", "button");
  head.appendChild(close);
  node.appendChild(head);

  const row = make("div", "keyspanel__send");
  row.appendChild(make("span", "keyspanel__sendlabel", SEND_WITH));
  const choice = make("div", "sendkey");
  choice.setAttribute("role", "group");
  choice.setAttribute("aria-label", SEND_WITH);
  const options = [SEND_KEY.ENTER, SEND_KEY.MOD_ENTER].map((each) => {
    const option = make("button", "sendkey__opt", sendKeyLabel(each));
    option.setAttribute("type", "button");
    option.setAttribute("data-lahe-send-key", each);
    option.addEventListener("click", () => {
      key.choose(each);
    });
    choice.appendChild(option);
    return { key: each, option };
  });
  row.appendChild(choice);
  node.appendChild(row);
  const list = make("ul", "keyspanel__list");
  node.appendChild(list);

  let listed: SendKey | null = null;
  function draw(): void {
    const current = key.read();
    for (const each of options) setAttribute(each.option, "aria-pressed", each.key === current ? "true" : "false");
    setSendTip(sendKeyLabel(current));
    if (listed === current) return;
    listed = current;
    list.textContent = "";
    for (const line of panelLines(current)) {
      const entry = make("li", "keyspanel__row");
      entry.appendChild(make("kbd", undefined, line.keys));
      entry.appendChild(make("span", undefined, line.hint));
      list.appendChild(entry);
    }
  }

  const popover = popovers.add({
    doc,
    shadow,
    owner: node,
    button: menuButton,
    show: () => {
      draw();
      node.setAttribute("data-shown", "open");
    },
    hide: (by) => {
      node.setAttribute("data-shown", "closed");
      if (by === "button" || by === "escape") menuButton.focus();
    }
  });
  close.addEventListener("click", () => {
    popover.close("button");
  });

  return {
    node,
    open: () => {
      popover.open();
    },
    draw
  };
}
