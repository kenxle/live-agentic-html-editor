/*
 * read-when: Changing how a name is typed, kept or given up in a row or a card of the Library.
 */

import type { RenameTarget } from "./state.ts";

export function cardIdAt(node: Element): string {
  return node.closest("details")?.getAttribute("data-session") ?? "";
}

export function targetOf(input: HTMLInputElement): RenameTarget {
  const named = input.getAttribute("data-rename") ?? "";
  if (!named.startsWith("session:")) return { kind: "review", review: named };
  return { kind: "session", session: named.slice("session:".length), card: cardIdAt(input) };
}

export function nameKey(target: RenameTarget): string {
  switch (target.kind) {
    case "review":
      return target.review + ":rename";
    case "session":
      return "session:" + target.card + ":rename";
  }
}

export function renameBody(target: RenameTarget, name: string): object {
  switch (target.kind) {
    case "review":
      return { review: target.review, name };
    case "session":
      return { session: target.session, name };
  }
}

export function renameField(node: EventTarget | null): HTMLInputElement | null {
  return node instanceof HTMLInputElement && node.hasAttribute("data-rename") ? node : null;
}

export interface RenameActs {
  readonly isDrawing: () => boolean;
  readonly draft: (target: RenameTarget, value: string) => void;
  readonly keepFocus: (target: RenameTarget) => void;
  readonly commit: (input: HTMLInputElement) => void;
  readonly giveUp: (target: RenameTarget) => void;
}

export function bindRenameField(main: HTMLElement, acts: RenameActs): void {
  const settled = new WeakSet<HTMLInputElement>();
  let pointerDown = false;
  document.addEventListener(
    "pointerdown",
    () => {
      pointerDown = true;
    },
    true
  );
  for (const ended of ["pointerup", "pointercancel"] as const) {
    document.addEventListener(
      ended,
      () => {
        pointerDown = false;
      },
      true
    );
  }
  main.addEventListener("input", (event) => {
    const input = renameField(event.target);
    if (input !== null) acts.draft(targetOf(input), input.value);
  });
  main.addEventListener("keydown", (event) => {
    const input = renameField(event.target);
    if (input === null || (event.key !== "Enter" && event.key !== "Escape")) return;
    event.preventDefault();
    const target = targetOf(input);
    settled.add(input);
    acts.keepFocus(target);
    if (event.key === "Enter") {
      acts.commit(input);
      return;
    }
    event.stopPropagation();
    acts.giveUp(target);
  });
  main.addEventListener("focusout", (event) => {
    const input = renameField(event.target);
    if (input === null || acts.isDrawing() || settled.has(input) || !input.isConnected) return;
    settled.add(input);
    const later = (): void => {
      window.setTimeout(() => {
        acts.commit(input);
      }, 0);
    };
    if (pointerDown) document.addEventListener("pointerup", later, { capture: true, once: true });
    else later();
  });
}
