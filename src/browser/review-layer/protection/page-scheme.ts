/*
 * read-when: The rail is dark on a light page, or light on a dark one.
 */

export type Scheme = "light" | "dark";
export interface SchemeDocument {
  readonly body: object | null;
  readonly documentElement: object | null;
}
export interface SchemeWindow {
  getComputedStyle?(element: object): { readonly backgroundColor: string };
  matchMedia?(query: string): { readonly matches: boolean };
}

const RGB = /^rgba?\((\d+),(\d+),(\d+)(?:,([\d.]+))?\)$/i;
const OPAQUE_ENOUGH = 0.5;
const HALF_BRIGHT = 0.5;

function brightnessOf(value: string): number | null {
  const [, red, green, blue, alpha] = RGB.exec(value.replace(/\s+/g, "")) ?? [];
  if (red === undefined || Number(alpha ?? 1) < OPAQUE_ENOUGH) return null;
  return (0.2126 * Number(red) + 0.7152 * Number(green) + 0.0722 * Number(blue)) / 255;
}

function systemScheme(win: SchemeWindow | null): Scheme {
  try {
    return win?.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  } catch {
    return "light";
  }
}

export function schemeOf(doc: SchemeDocument | null, win: SchemeWindow | null): Scheme {
  if (doc && win?.getComputedStyle) {
    for (const element of [doc.body, doc.documentElement]) {
      if (!element) continue;
      const brightness = brightnessOf(win.getComputedStyle(element).backgroundColor);
      if (brightness !== null) return brightness < HALF_BRIGHT ? "dark" : "light";
    }
  }
  return systemScheme(win);
}
