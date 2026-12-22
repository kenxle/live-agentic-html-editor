/*
 * read-when: Changing where focus goes on the Library page after a draw or a click, or when typing or the keyboard is lost.
 */

export interface FocusKeeper {
  readonly ask: (key: string) => void;
  readonly around: (draw: () => void) => void;
  readonly awayInTab: () => void;
}

interface Selection {
  readonly start: number | null;
  readonly end: number | null;
  readonly direction: "forward" | "backward" | "none" | null;
}

interface Held {
  readonly key: string;
  readonly asked: boolean;
  readonly selection: Selection | null;
}

function selectionOf(node: Element | null): Selection | null {
  if (!(node instanceof HTMLInputElement)) return null;
  return { start: node.selectionStart, end: node.selectionEnd, direction: node.selectionDirection };
}

export function createFocusKeeper(document: Document, mayFocusPage: () => boolean): FocusKeeper {
  let held: Held | null = null;
  let away = false;

  function give(wanted: Held): void {
    const target = document.querySelector('[data-key="' + CSS.escape(wanted.key) + '"]');
    if (!(target instanceof HTMLElement) || target === document.activeElement) return;
    target.focus({ preventScroll: !wanted.asked });
    if (!(target instanceof HTMLInputElement)) return;
    const selection = wanted.selection;
    if (selection === null) target.select();
    else target.setSelectionRange(selection.start, selection.end, selection.direction ?? "none");
  }

  function settle(): void {
    const wanted = held;
    if (wanted === null || away) return;
    held = null;
    if (mayFocusPage()) give(wanted);
  }

  const back = (): void => {
    if (!away) return;
    away = false;
    settle();
  };
  document.defaultView?.addEventListener("focus", back);
  document.addEventListener("pointerdown", back, true);
  document.addEventListener("keydown", back, true);

  return {
    ask: (key) => {
      held = { key, asked: true, selection: null };
    },
    around: (draw) => {
      const active = document.activeElement;
      const key = active?.getAttribute("data-key") ?? null;
      const selection = selectionOf(active);
      draw();
      if (held === null && key !== null && document.activeElement !== active) held = { key, asked: false, selection };
      settle();
    },
    awayInTab: () => {
      away = true;
    }
  };
}
