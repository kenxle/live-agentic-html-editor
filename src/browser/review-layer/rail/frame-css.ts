/*
 * read-when: Changing how the rail itself or its grip looks.
 */

import { RAIL_EDGE_GAP, RAIL_DEFAULT_CSS_WIDTH } from "./rail-width.ts";

export const FRAME_CSS: string = [
  "*{box-sizing:border-box;margin:0;padding:0;font:inherit;color:inherit}",
  "button{background:none;border:0;cursor:pointer;font:inherit;color:inherit}",
  ":focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:6px}",

  ".rail{position:fixed;top:16px;right:" + String(RAIL_EDGE_GAP) + "px;bottom:16px;",
  "width:" + RAIL_DEFAULT_CSS_WIDTH + ";",
  "pointer-events:auto;",
  "display:flex;flex-direction:column;background:var(--paper);color:var(--ink);",
  "border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow);",
  "overflow:hidden;font-size:13px;line-height:1.45;letter-spacing:.005em}",
  ".rail[hidden]{display:none}",

  ".grip{position:absolute;left:0;top:0;bottom:0;width:8px;z-index:6;",
  "cursor:col-resize;touch-action:none;background:none;border:0;padding:0}",
  ".grip::after{content:'';position:absolute;left:3px;top:0;bottom:0;width:2px;background:transparent}",
  ".grip:hover::after,.grip:focus-visible::after{background:var(--line)}",
  ".grip[data-lahe-dragging]::after{background:var(--accent)}",

  ".rail[data-lahe-resizing]{-webkit-user-select:none;user-select:none}",
  ".rail[data-lahe-resizing]>*:not(.grip){pointer-events:none}"
].join("");
