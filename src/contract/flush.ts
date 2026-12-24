/*
 * read-when: Changing how often the layer posts to the helper, what flushes at once, or the size of an unload body.
 */

export const FLUSH = {
  HELPER_DEBOUNCE_MS: 750,
  DRAFT_FLOOR_MS: 10000,
  RUN_DRAFT_FLOOR_MS: 30000,
  PRESS_QUIET_MS: 3000,
  PRESS_CAP_MS: 10000,
  IMMEDIATE_ON: ["blur", "hide", "ready", "navigation", "unload"],
  KEEPALIVE_MAX_BYTES: 65536
} as const;
export type ImmediateFlushReason = (typeof FLUSH.IMMEDIATE_ON)[number];
