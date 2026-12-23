/*
 * read-when: A page asks Lahe too often or too seldom for the focus it has.
 */

export const ATTENTION = { FOCUSED: "focused", VISIBLE: "visible", HIDDEN: "hidden" } as const;
export type Attention = (typeof ATTENTION)[keyof typeof ATTENTION];

export const POLL_INTERVAL_MS = 1000;
export const VISIBLE_POLL_INTERVAL_MS = 30000;

export const RETURN_EVENTS = ["keydown", "pointerdown", "pointermove"] as const;

const RETURN_OPTIONS = { capture: true, passive: true } as const;

export interface AttentionDocument {
  readonly hidden?: boolean;
  hasFocus?(): boolean;
  addEventListener(type: string, run: (event: Event) => void, options?: boolean | AddEventListenerOptions): void;
  removeEventListener(type: string, run: (event: Event) => void, options?: boolean | AddEventListenerOptions): void;
}

export interface AttentionWindow {
  addEventListener(type: string, run: (event: Event) => void): void;
  removeEventListener(type: string, run: (event: Event) => void): void;
}

export interface AttentionWatch {
  now(): Attention;
  start(): void;
  stop(): void;
}

export function attentionOf(doc: Pick<AttentionDocument, "hidden" | "hasFocus"> | null): Attention {
  if (doc === null) return ATTENTION.FOCUSED;
  if (doc.hidden === true) return ATTENTION.HIDDEN;
  if (typeof doc.hasFocus !== "function") return ATTENTION.FOCUSED;
  try {
    return doc.hasFocus() ? ATTENTION.FOCUSED : ATTENTION.VISIBLE;
  } catch {
    return ATTENTION.FOCUSED;
  }
}

export function pollIntervalFor(attention: Attention): number | null {
  if (attention === ATTENTION.HIDDEN) return null;
  return attention === ATTENTION.VISIBLE ? VISIBLE_POLL_INTERVAL_MS : POLL_INTERVAL_MS;
}

export function createAttentionWatch(options: {
  readonly document: AttentionDocument | null;
  readonly window: AttentionWindow | null;
  readonly onHide: () => void;
  readonly onPersonActed: () => void;
  readonly onChange: (next: Attention, was: Attention) => void;
}): AttentionWatch {
  const { document: doc, window: win } = options;
  let current: Attention = ATTENTION.FOCUSED;

  function look(): void {
    const next = attentionOf(doc);
    if (next === current) return;
    const was = current;
    current = next;
    options.onChange(next, was);
  }

  function changed(event: Event): void {
    if (event.type === "visibilitychange" && doc?.hidden === true) options.onHide();
    look();
  }

  function acted(event: Event): void {
    if (event.isTrusted) options.onPersonActed();
    if (current !== ATTENTION.FOCUSED) look();
  }

  return {
    now: () => current,
    start: () => {
      doc?.addEventListener("visibilitychange", changed);
      for (const type of RETURN_EVENTS) doc?.addEventListener(type, acted, RETURN_OPTIONS);
      win?.addEventListener("focus", changed);
      win?.addEventListener("blur", changed);
      current = attentionOf(doc);
    },
    stop: () => {
      doc?.removeEventListener("visibilitychange", changed);
      for (const type of RETURN_EVENTS) doc?.removeEventListener(type, acted, RETURN_OPTIONS);
      win?.removeEventListener("focus", changed);
      win?.removeEventListener("blur", changed);
    }
  };
}
