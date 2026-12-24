/*
 * read-when: A press on a card is lost, or a card that waits for a press never moves.
 */

export interface PressWatch {
  isDown(): boolean;
  stop(): void;
}

function isElement(target: EventTarget | null): target is Element {
  return target !== null && "closest" in target;
}

export function createPressWatch(doc: Document, shadow: ShadowRoot, over: () => void): PressWatch {
  let press: object | null = null;

  shadow.addEventListener(
    "pointerdown",
    (event) => {
      const onCard = "button" in event && event.button === 0 && isElement(event.target) && event.target.closest("[data-card-id]");
      press = onCard ? {} : null;
    },
    true
  );

  const released = (): void => {
    const ended = press;
    if (!ended) return;
    doc.defaultView?.setTimeout(() => {
      if (press !== ended) return;
      press = null;
      over();
    }, 0);
  };
  const stop = (): void => {
    doc.removeEventListener("pointerup", released, true);
    doc.removeEventListener("pointercancel", released, true);
    press = null;
  };
  try {
    doc.addEventListener("pointerup", released, true);
    doc.addEventListener("pointercancel", released, true);
  } catch (error) {
    stop();
    throw error;
  }

  return { isDown: () => press !== null, stop };
}
