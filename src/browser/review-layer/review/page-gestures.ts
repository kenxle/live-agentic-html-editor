/*
 * read-when: Adding a listener on the reviewed page for comments, or one piles up.
 */

import { isInsideOverlay } from "../../../contract/markers.ts";
import { GESTURE, gestureFor } from "../../../domain/gestures.ts";
import type { ClickInput, GestureDecision, KeyDownInput, ReviewState } from "../../../domain/gestures.ts";
import { GROUP, on } from "../listeners.ts";
import type { ListenerHandle } from "../listeners.ts";
import type { ElementPick } from "./element-pick.ts";
import type { PillOffer } from "./pill-offer.ts";

export interface PageGestures {
  bind: () => number;
  release: () => void;
}

export function createPageGestures(options: {
  readonly document: Document;
  readonly window: Window | null;
  readonly pick: ElementPick;
  readonly offer: PillOffer;
  readonly isTyping: () => boolean;
  readonly commentOnSelection: () => void;
  readonly commentOnElement: (element: Element) => void;
}): PageGestures {
  const page = options.document;
  const view = options.window;
  const { pick, offer } = options;
  let bound: readonly ListenerHandle[] = [];

  const inOverlay = (target: EventTarget | null): boolean => target instanceof Node && isInsideOverlay(target);

  const stateAt = (target: EventTarget | null): ReviewState => {
    const selection = view?.getSelection();
    return {
      hasSelection: !!selection && selection.rangeCount > 0 && !selection.isCollapsed,
      inOverlay: inOverlay(target),
      pickMode: pick.isActive(),
      inCommentBox: options.isTyping()
    };
  };

  const decide = (event: Event, input: KeyDownInput | ClickInput): GestureDecision => {
    const got = gestureFor(input);
    if (got.preventDefault) event.preventDefault();
    return got;
  };

  const keydown = (event: KeyboardEvent): void => {
    if (inOverlay(event.target)) return;
    if (event.key === "Escape") offer.withdraw();
    const got = decide(event, {
      ...stateAt(event.target),
      type: "keydown",
      key: event.key,
      metaKey: event.metaKey,
      ctrlKey: event.ctrlKey,
      shiftKey: event.shiftKey
    });
    if (got.gesture === GESTURE.COMMENT_ON_SELECTION) {
      options.commentOnSelection();
    } else if (got.gesture === GESTURE.ENTER_ELEMENT_PICK) {
      offer.withdraw();
      pick.start();
    } else if (got.gesture === GESTURE.CANCEL && pick.isActive()) {
      pick.stop();
    }
  };

  const click = (event: MouseEvent): void => {
    if (inOverlay(event.target)) return;
    const got = gestureFor({
      ...stateAt(event.target),
      type: "click",
      metaKey: event.metaKey,
      ctrlKey: event.ctrlKey,
      shiftKey: event.shiftKey
    });
    if (got.gesture !== GESTURE.PICK_ELEMENT) return;
    if (got.preventDefault) event.preventDefault();
    event.stopPropagation();
    const element = pick.take(event.target);
    if (element) options.commentOnElement(element);
  };

  const release = (): void => {
    for (const handle of bound) handle.off();
    bound = [];
  };

  const releasedPointer = (): void => {
    offer.released();
  };

  return {
    bind: () => {
      release();
      offer.withdraw();
      const listen = <K extends keyof DocumentEventMap>(
        type: K,
        run: (event: DocumentEventMap[K]) => void,
        capture: boolean
      ): ListenerHandle => on<DocumentEventMap[K]>(page, type, run, capture, GROUP.COMMENTS);
      const handles = [
        listen("keydown", keydown, true),
        listen("mousemove", (event) => {
          pick.over(event.target);
        }, true),
        listen("click", click, true),
        listen("selectionchange", () => {
          offer.selectionMoved();
        }, false),
        listen("pointerdown", (event) => {
          if (!inOverlay(event.target)) offer.pressed();
        }, true),
        listen("pointermove", (event) => {
          offer.pointerMoved(event.buttons);
        }, true),
        listen("pointerup", releasedPointer, true),
        listen("pointercancel", releasedPointer, true),
        listen("mouseup", releasedPointer, true)
      ];
      if (view) {
        handles.push(
          on<Event>(view, "scroll", () => {
            offer.withdraw();
          }, true, GROUP.COMMENTS)
        );
      }
      bound = handles;
      offer.selectionMoved();
      return handles.length;
    },
    release
  };
}
