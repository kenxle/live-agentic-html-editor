/*
 * read-when: Changing how the magnifier or the zoom view looks, or its words.
 */

import { RAIL_TOKENS, RAIL_TOKENS_DARK } from "./rail-theme.ts";
import { BUTTON_SIZE } from "./zoom-rules.ts";

export const ZOOM_WORDS = {
  OPEN: "Zoom: open a full-screen view",
  DIALOG: "Zoomed view",
  TOOLBAR: "Zoom controls",
  ZOOM_IN: "Zoom in",
  ZOOM_OUT: "Zoom out",
  FIT: "Fit to window",
  ACTUAL: "Actual size",
  CLOSE: "Close (Esc)"
} as const;

export const MAGNIFIER_ICON: string = [
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" ',
  'stroke-linecap="round" aria-hidden="true" focusable="false">',
  '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L20.5 20.5M10.5 7.75v5.5M7.75 10.5h5.5"/>',
  "</svg>"
].join("");

export const ZOOM_CSS: string = [
  ":host{all:initial;position:fixed;inset:0;z-index:2147483001;pointer-events:none;",
  "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;",
  RAIL_TOKENS + ";--dim:rgba(18,20,26,.74)}",
  ":host([data-lahe-scheme='dark']){",
  RAIL_TOKENS_DARK + ";--dim:rgba(0,0,0,.8)}",
  "*{box-sizing:border-box;margin:0;padding:0}",
  "button{font:inherit;color:inherit;background:none;border:0;cursor:pointer}",
  ":focus-visible{outline:2px solid var(--accent);outline-offset:2px}",
  ".zbtn{position:fixed;top:0;left:0;width:" + String(BUTTON_SIZE) + "px;height:" + String(BUTTON_SIZE) + "px;",
  "display:flex;align-items:center;justify-content:center;border-radius:8px;",
  "background:var(--paper);color:var(--ink-soft);border:1px solid var(--line);box-shadow:var(--shadow);",
  "pointer-events:auto;opacity:0;visibility:hidden;transition:opacity .15s,visibility 0s linear .15s}",
  ".zbtn[data-shown='true']{opacity:1;visibility:visible;transition:opacity .15s}",
  ".zbtn:hover{color:var(--ink);background:var(--surface)}",
  ".zv{position:fixed;inset:0;pointer-events:auto;background:var(--dim);overflow:hidden;",
  "cursor:grab;touch-action:none;-webkit-user-select:none;user-select:none;outline:none}",
  ".zv[hidden]{display:none}",
  ".zv[data-dragging='true']{cursor:grabbing}",
  ".zv__content{position:absolute;left:0;top:0;box-shadow:0 10px 40px rgba(0,0,0,.35)}",
  ".zv__content>svg,.zv__content>img{display:block;width:100%;height:100%;max-width:none;max-height:none}",
  ".zv__bar{position:absolute;top:16px;right:16px;display:flex;align-items:center;gap:2px;padding:4px;",
  "background:var(--paper);color:var(--ink);border:1px solid var(--line);border-radius:10px;",
  "box-shadow:var(--shadow);font-size:12.5px;cursor:default}",
  ".zv__btn{min-width:30px;height:28px;padding:0 8px;border-radius:7px;color:var(--ink-soft);",
  "font-size:13px;font-weight:550;display:flex;align-items:center;justify-content:center}",
  ".zv__btn:hover{background:var(--surface);color:var(--ink)}",
  ".zv__pct{min-width:52px;text-align:center;font-variant-numeric:tabular-nums;color:var(--ink)}",
  ".zv__sep{width:1px;height:18px;background:var(--line);margin:0 4px}"
].join("");
