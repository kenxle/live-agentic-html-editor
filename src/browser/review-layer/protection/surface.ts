/*
 * read-when: Adding anything drawn over the page, or Lahe's host is missing or doubled.
 */

import { markChrome } from "../../../contract/markers.ts";
import { schemeOf } from "./page-scheme.ts";
import type { Scheme } from "./page-scheme.ts";
import { SCHEME_ATTR, SURFACE_ID } from "./surface-names.ts";
import { fenceTypingKeys } from "./typing-fence.ts";

export interface Surface {
  readonly host: HTMLElement | null;
  readonly root: ShadowRoot | null;
}
export interface LayerSurface {
  surface: () => Surface;
  addSurfaceStyle: (key: string, cssText: string) => HTMLStyleElement | null;
  pageScheme: () => Scheme;
  refreshScheme: () => Scheme;
  setHidden: (hidden: boolean) => void;
  remove: () => void;
}

interface Built {
  readonly host: HTMLDivElement;
  readonly root: ShadowRoot;
  readonly styles: Map<string, HTMLStyleElement>;
}

const HIDDEN_ATTR = "data-lahe-hidden";
const HOST_INLINE_STYLE = [
  "position:fixed",
  "inset:0",
  "pointer-events:none",
  "z-index:2147483000",
  "border:0",
  "margin:0",
  "padding:0",
  "background:transparent"
].join(";");

export const HOST_STYLE_TEXT: string = [
  "@media print {",
  "  :host { display: none !important; }",
  "}",
  ":host([" + HIDDEN_ATTR + "]) { display: none !important; }"
].join("\n");

export function createSurface(doc: Document | null, win: (Window & typeof globalThis) | null): LayerSurface {
  let built: Built | null = null;
  let hidden = false;

  const pageScheme = (): Scheme => schemeOf(doc, win);

  const stampScheme = (host: HTMLElement): Scheme => {
    const scheme = pageScheme();
    host.setAttribute(SCHEME_ATTR, scheme);
    return scheme;
  };

  const stampHidden = (host: HTMLElement): void => {
    if (hidden) host.setAttribute(HIDDEN_ATTR, "true");
    else host.removeAttribute(HIDDEN_ATTR);
  };

  const build = (page: Document): Built => {
    if (page.getElementById(SURFACE_ID)) {
      throw new Error(
        "highlight.surface: the page already holds " +
          SURFACE_ID +
          ", so this would be the second one. Everything the library draws goes in the ONE surface: " +
          "pass the same highlights instance around (highlight.shared), or call teardown() first."
      );
    }
    const host = page.createElement("div");
    host.id = SURFACE_ID;
    markChrome(host);
    host.setAttribute("style", HOST_INLINE_STYLE);
    const root = host.attachShadow({ mode: "closed" });
    (page.querySelector("body") ?? page.documentElement).append(host);
    const style = page.createElement("style");
    style.textContent = HOST_STYLE_TEXT;
    root.append(style);
    fenceTypingKeys(root);
    if (hidden) stampHidden(host);
    stampScheme(host);
    return { host, root, styles: new Map() };
  };

  const current = (): Built | null => {
    if (!doc) return null;
    if (!built?.host.isConnected) built = build(doc);
    return built;
  };

  return {
    surface: () => {
      const made = current();
      return { host: made?.host ?? null, root: made?.root ?? null };
    },
    addSurfaceStyle: (key, cssText) => {
      const made = current();
      if (!doc || !made) return null;
      const known = made.styles.get(key);
      if (known?.getRootNode() === made.root) return known;
      const style = doc.createElement("style");
      style.textContent = cssText;
      made.root.append(style);
      made.styles.set(key, style);
      return style;
    },
    pageScheme,
    refreshScheme: () => (built ? stampScheme(built.host) : pageScheme()),
    setHidden: (next) => {
      hidden = next;
      if (built) stampHidden(built.host);
    },
    remove: () => {
      built?.host.remove();
      built = null;
    }
  };
}
