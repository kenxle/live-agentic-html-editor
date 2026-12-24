/*
 * read-when: Adding a button to the Library page, or naming what one asks for.
 */

import type { ClickAction } from "./state.ts";

const ACTS = [
  "open",
  "pickup",
  "launch",
  "menu",
  "star",
  "rename",
  "rename-session",
  "pages",
  "more",
  "handoff",
  "copy",
  "close-panel",
  "show-missing",
  "hide-missing",
  "reload",
  "move",
  "read",
  "cancel"
] as const;
export type Act = (typeof ACTS)[number];

export function actOf(value: string | null): Act | null {
  return ACTS.find((act) => act === value) ?? null;
}

export function clickActionOf(value: string | null): ClickAction {
  return value === "pickup" || value === "launch" ? value : "open";
}
