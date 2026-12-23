/*
 * read-when: Changing how the rail writes a time.
 */

const STAMP_FORMAT: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };
const CLOCK_FORMAT: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };

let stampFormat: Intl.DateTimeFormat | null = null;
let clockFormat: Intl.DateTimeFormat | null = null;

function parsed(at: string | null | undefined): Date | null {
  if (!at) return null;
  const date = new Date(at);
  return Number.isFinite(date.getTime()) ? date : null;
}

export function timestampLabel(at: string | null | undefined): string {
  const date = parsed(at);
  if (date === null) return "";
  try {
    stampFormat ??= new Intl.DateTimeFormat(undefined, STAMP_FORMAT);
    return stampFormat.format(date);
  } catch {
    return date.toLocaleString();
  }
}

export function captionTimeLabel(at: string | null | undefined, now: Date = new Date()): string {
  const date = parsed(at);
  if (date === null) return "";
  const sameDay =
    date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
  if (!sameDay) return timestampLabel(at);
  try {
    clockFormat ??= new Intl.DateTimeFormat(undefined, CLOCK_FORMAT);
    return clockFormat.format(date);
  } catch {
    return date.toLocaleTimeString();
  }
}

export function fullTime(at: string): string | null {
  return parsed(at)?.toLocaleString() ?? null;
}
