/*
 * read-when: A time on a card of the Done tab is wrong, or is written at every refresh.
 */

import { setAttribute, setText } from "../elements.ts";
import type { AttributeHolder, TextHolder } from "../elements.ts";
import { captionTimeLabel, fullTime } from "../time-words.ts";

export function drawTurnTime(time: AttributeHolder & TextHolder, at: string | null): void {
  setText(time, captionTimeLabel(at));
  setAttribute(time, "datetime", at);
  setAttribute(time, "title", at === null ? null : fullTime(at));
}
