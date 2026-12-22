/*
 * read-when: Changing what a session name may hold, how a long one is cut, or which names a hand-off may carry.
 */

export const NAME_MAX = 80;
export const NAME_SOURCE_PAGE = "page";

const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g;

export interface Named {
  readonly name?: string | undefined;
  readonly name_source?: "page" | undefined;
}

function stripName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const stripped = value.replace(UNSAFE, "").trim();
  return stripped === "" ? null : stripped;
}

export function cleanName(value: unknown): string | null {
  const stripped = stripName(value);
  if (stripped === null) return null;
  const chars = Array.from(stripped);
  if (chars.length <= NAME_MAX) return stripped;
  const cut = chars.slice(0, NAME_MAX).join("").trim();
  return cut === "" ? null : cut;
}

export function fitName(value: unknown): string | null {
  const full = stripName(typeof value === "string" ? value.replace(/\s+/g, " ") : value);
  if (full === null) return null;
  const chars = Array.from(full);
  if (chars.length <= NAME_MAX) return full;
  const room = chars.slice(0, NAME_MAX - 1).join("");
  const atWord = chars[NAME_MAX - 1] === " " ? room : room.replace(/\s+\S*$/, "");
  const kept = atWord.replace(/[\s,:;.\-]+$/, "");
  return (kept === "" ? room.trim() : kept) + "\u2026";
}

export function handoffName(session: Named | null | undefined): string | null {
  if (session === null || session === undefined || session.name_source === NAME_SOURCE_PAGE) return null;
  return cleanName(session.name);
}
