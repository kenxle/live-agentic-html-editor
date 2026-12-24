/*
 * read-when: Something an open edit draws stays on the screen after it, or is missing.
 */

import type { Platform } from "../../../domain/gestures.ts";
import { shared as listeners } from "../listeners.ts";
import type { Highlights } from "../protection/highlight.ts";
import { attemptEach } from "./attempt.ts";
import { createEditBar } from "./edit-bar.ts";
import type { BarActions, BarState, EditBar } from "./edit-bar.ts";
import { createEditFrame } from "./edit-frame.ts";
import type { EditFrame, FrameSubject } from "./edit-frame.ts";
import { EDIT_STYLE } from "./edit-styles.ts";
import { createPageRoom } from "./page-room.ts";
import { createWriteHereLine } from "./write-here-line.ts";
import type { WriteHereLine } from "./write-here-line.ts";
import { createWritingAids } from "./writing-aids.ts";
import type { WritingAids } from "./writing-aids.ts";

export interface EditDrawing {
  readonly bar: EditBar;
  readonly frame: EditFrame;
  readonly line: WriteHereLine;
  readonly aids: WritingAids;
  show: (bar: BarState, blankUnit: Element | null) => void;
  hide: () => void;
  forget: () => void;
}

export function createEditDrawing(options: {
  readonly document: Document;
  readonly window: Window;
  readonly highlights: Highlights;
  readonly platform: Platform;
  readonly actions: BarActions;
  readonly subject: () => FrameSubject | null;
  readonly isWanted: () => boolean;
  readonly write: (after: Element) => void;
}): EditDrawing {
  const { document: page, window: view, highlights, platform, actions, subject, isWanted, write } = options;
  const drawnOn = { document: page, window: view };
  const surface = (): ShadowRoot | null => {
    const { root } = highlights.surface();
    highlights.addSurfaceStyle("editing", EDIT_STYLE);
    return root;
  };
  const room = createPageRoom({ ...drawnOn, highlights, listeners });
  const bar = createEditBar({ document: page, platform, actions });
  const aids = createWritingAids({ ...drawnOn, surface });
  const frame = createEditFrame({ ...drawnOn, surface, bar, room, subject, placed: aids.follow });
  const barRect = (): DOMRect | null => (bar.node.style.display === "none" ? null : bar.node.getBoundingClientRect());
  const keepClearOf = (): ReturnType<Parameters<typeof createWriteHereLine>[0]["keepClearOf"]> => ({ frame: frame.rect(), bar: barRect() });
  const line = createWriteHereLine({ ...drawnOn, surface, isWanted, keepClearOf, write });
  const hide = (): void => {
    attemptEach(() => { aids.placeholderOn(null); }, line.remove, frame.hide);
  };

  return {
    bar,
    frame,
    line,
    aids,
    show: (state, blankUnit) => {
      bar.show(state);
      frame.changed();
      aids.placeholderOn(blankUnit);
    },
    hide,
    forget: () => {
      hide();
      attemptEach(room.drop, frame.forget, aids.forget);
    }
  };
}
