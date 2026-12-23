/*
 * read-when: Changing which characters a menu title or path may hold, or how long it may be.
 */

export const MENU_TITLE_MAX = 120;
export const MENU_PATH_HINT_MAX = 200;

const UNSAFE_CHARS = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu;

export function menuText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const clean = value.replace(UNSAFE_CHARS, "");
  const cut = clean.length > max ? Array.from(clean).slice(0, max).join("") : clean;
  return cut.trim() || null;
}
