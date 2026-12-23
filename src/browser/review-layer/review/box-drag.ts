/*
 * read-when: Moving the comment box by its grip fails or loses the caret.
 */

import { dragTo } from "./box-size.ts";
import type { Corner } from "./box-size.ts";

interface Drag {
  readonly dx: number;
  readonly dy: number;
  readonly width: number;
  readonly height: number;
}

const DRAGGING = "data-lahe-dragging";

export function createBoxDrag(options: {
  readonly box: HTMLElement;
  readonly grip: HTMLElement;
  readonly window: Window;
  readonly onMove: (corner: Corner) => void;
}): void {
  const { box, grip } = options;
  const view = options.window;
  let from: Drag | null = null;

  const captured = (change: () => void): void => {
    try {
      change();
    } catch {
      return;
    }
  };

  const release = (event: PointerEvent): void => {
    if (!from) return;
    from = null;
    box.removeAttribute(DRAGGING);
    captured(() => {
      grip.releasePointerCapture(event.pointerId);
    });
  };

  grip.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const rect = box.getBoundingClientRect();
    from = { dx: event.clientX - rect.left, dy: event.clientY - rect.top, width: rect.width, height: rect.height };
    box.setAttribute(DRAGGING, "true");
    captured(() => {
      grip.setPointerCapture(event.pointerId);
    });
  });
  grip.addEventListener("pointermove", (event) => {
    if (!from) return;
    event.preventDefault();
    const corner = dragTo(
      { top: event.clientY - from.dy, left: event.clientX - from.dx },
      from,
      { width: view.innerWidth, height: view.innerHeight }
    );
    box.style.top = String(Math.round(corner.top)) + "px";
    box.style.left = String(Math.round(corner.left)) + "px";
    options.onMove(corner);
  });
  grip.addEventListener("pointerup", release);
  grip.addEventListener("pointercancel", release);
}
