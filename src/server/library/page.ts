/*
 * read-when: Changing the Library page's HTML, the files it may load, or its response headers.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { CATALOG_TOKEN_META, route } from "../../contract/routes.ts";
import { DOC_STYLE_ASSET, FONT_ASSET_DIR, FONT_ASSETS, FONT_SOURCE_DIR, styleSheet } from "../rendering/doc-style.ts";
import { LIBRARY_ICON_URI, LIBRARY_LINK } from "../rendering/tab-icon.ts";
import { PAGE_STYLE } from "./page-style.ts";

const REPO_ROOT = path.join(import.meta.dirname, "..", "..", "..");
const LIBRARY_SCRIPT = "lahe-library.js";

export interface AssetSource {
  readonly file: string | null;
  readonly contentType: string;
}

export interface Asset {
  readonly contentType: string;
  readonly bytes: Buffer;
}

const FILES: readonly (readonly [string, AssetSource])[] = [
  [LIBRARY_SCRIPT, { file: path.join(REPO_ROOT, "dist", LIBRARY_SCRIPT), contentType: "application/javascript; charset=utf-8" }],
  [DOC_STYLE_ASSET, { file: null, contentType: "text/css; charset=utf-8" }],
  ...FONT_ASSETS.map(
    (font) => [FONT_ASSET_DIR + "/" + font, { file: path.join(FONT_SOURCE_DIR, font), contentType: "font/woff2" }] as const
  )
];

export const ASSETS: Readonly<Record<string, AssetSource>> = Object.fromEntries(FILES);

const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "connect-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "style-src 'self' 'sha256-" + crypto.createHash("sha256").update(PAGE_STYLE, "utf8").digest("base64") + "'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'"
].join("; ");

export function securityHeaders(): Record<string, string> {
  return {
    "Content-Security-Policy": CONTENT_SECURITY_POLICY,
    "X-Frame-Options": "DENY",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  };
}

export function readAsset(name: unknown): Asset | null {
  if (typeof name !== "string" || !Object.hasOwn(ASSETS, name)) return null;
  const entry = ASSETS[name];
  if (entry === undefined) return null;
  if (entry.file === null) return { contentType: entry.contentType, bytes: Buffer.from(styleSheet(), "utf8") };
  try {
    return { contentType: entry.contentType, bytes: fs.readFileSync(entry.file) };
  } catch {
    return null;
  }
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function renderPage(token: string): string {
  const assets = route("catalog.asset").path;
  return [
    "<!doctype html>",
    '<html lang="en"><head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="' + CATALOG_TOKEN_META + '" content="' + escapeAttribute(token) + '">',
    "<title>Lahe Library</title>",
    LIBRARY_LINK,
    '<link rel="stylesheet" href="' + assets + DOC_STYLE_ASSET + '">',
    "<style>" + PAGE_STYLE + "</style>",
    '<script src="' + assets + LIBRARY_SCRIPT + '" defer></script>',
    "</head><body>",
    '<header class="lib-head"><h1><img class="lib-brandmark" src="' +
      LIBRARY_ICON_URI +
      '" alt="" aria-hidden="true" width="32" height="32">Lahe Library</h1><p class="lib-agent" id="lahe-catalog-agent"></p></header>',
    '<div class="lib-tools" role="search">',
    '<input type="search" id="lahe-catalog-search" aria-label="Search the Library" autocomplete="off">',
    '<select id="lahe-catalog-project" aria-label="Filter by project"></select>',
    "</div>",
    '<div class="lib-banner" id="lahe-catalog-banner" role="status" aria-live="polite"></div>',
    '<main id="lahe-catalog-main" data-container="Lahe Library"><p class="lib-quiet" id="lahe-catalog-status">Loading the Library.</p></main>',
    '<dialog class="lib-dialog" id="lahe-catalog-confirm" aria-labelledby="lahe-catalog-confirm-title"></dialog>',
    "</body></html>",
    ""
  ].join("\n");
}
