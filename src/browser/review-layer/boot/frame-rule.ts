/*
 * read-when: Lahe starts inside a frame, or does not start in one that asked for it.
 */

import { FRAMES_ALLOW, SCRIPT_ATTR } from "../../../contract/script-tag.ts";

export const SKIPPED_FRAMED = "framed";

export interface FrameDecision {
  readonly framed: boolean;
  readonly skip: boolean;
  readonly reason: typeof SKIPPED_FRAMED | null;
}

export const FRAMED_REASON: string =
  "this document is inside a frame, so the library did not boot. The window that framed it owns the review. Add " +
  SCRIPT_ATTR.FRAMES + '="' + FRAMES_ALLOW + '" to the script tag to review a framed document anyway.';

export function isFramed(win: { readonly top?: unknown } | null): boolean {
  if (!win) return false;
  try {
    return Boolean(win.top) && win.top !== win;
  } catch {
    return true;
  }
}

export function frameDecision(win: { readonly top?: unknown } | null, frames: string | null): FrameDecision {
  const framed = isFramed(win);
  const skip = framed && frames?.toLowerCase() !== FRAMES_ALLOW;
  return { framed, skip, reason: skip ? SKIPPED_FRAMED : null };
}
