/*
 * read-when: Changing how the Library words a time or decides what counts as today.
 */

export type FormatTime = (iso: string | null) => string;

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string | undefined): Intl.DateTimeFormat {
  const key = timeZone ?? "";
  const made = formatters.get(key);
  if (made !== undefined) return made;
  const formatter = new Intl.DateTimeFormat("en-US", {
    ...(timeZone === undefined ? {} : { timeZone }),
    year: "numeric",
    month: "short",
    day: "numeric",
    weekday: "short",
    hour: "numeric",
    minute: "2-digit"
  });
  formatters.set(key, formatter);
  return formatter;
}

interface Parts {
  year: string;
  month: string;
  day: string;
  weekday: string;
  hour: string;
  minute: string;
  dayPeriod: string;
}

function partsOf(formatter: Intl.DateTimeFormat, ms: number): Parts {
  const parts: Parts = { year: "", month: "", day: "", weekday: "", hour: "", minute: "", dayPeriod: "" };
  for (const part of formatter.formatToParts(new Date(ms))) {
    switch (part.type) {
      case "year":
        parts.year = part.value;
        break;
      case "month":
        parts.month = part.value;
        break;
      case "day":
        parts.day = part.value;
        break;
      case "weekday":
        parts.weekday = part.value;
        break;
      case "hour":
        parts.hour = part.value;
        break;
      case "minute":
        parts.minute = part.value;
        break;
      case "dayPeriod":
        parts.dayPeriod = part.value;
        break;
      case "era":
      case "fractionalSecond":
      case "literal":
      case "second":
      case "timeZoneName":
      case "unknown":
        break;
    }
  }
  return parts;
}

export function timeFormatter(now: number, timeZone?: string): FormatTime {
  const formatter = formatterFor(timeZone);
  const today = partsOf(formatter, now);
  return (iso) => {
    const ms = iso === null ? Number.NaN : Date.parse(iso);
    if (!Number.isFinite(ms)) return "unknown time";
    const then = partsOf(formatter, ms);
    const clock = then.hour + ":" + then.minute + " " + then.dayPeriod;
    if (then.year === today.year && then.month === today.month && then.day === today.day) return clock;
    if (then.year === today.year) return then.weekday + " " + then.month + " " + then.day + ", " + clock;
    return then.month + " " + then.day + ", " + then.year;
  };
}
