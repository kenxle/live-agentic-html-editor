/*
 * read-when: Changing how the bar, the frame or "+ Write here" looks.
 */

export const FRAME_CLASS = "lahe-edit-frame" as const;
export const BAR_CLASS = "lahe-edit-bar" as const;

const ACCENT = "#3c56a5";
const ACCENT_INK = "#2c3f7d";
const ACCENT_DARK = "#93a7ea";
const ACCENT_INK_DARK = "#b7c4f2";

const INK = "#111111";
const PAPER = "#ffffff";
const PAPER_DARK = "#1b1b1d";
const INK_DARK = "#f2f2f2";
const BLACK_SHADE = "rgba(0, 0, 0, 0.4)";

const FRAME_WASH = "rgba(60, 86, 165, 0.045)";
const FRAME_HALO = "rgba(60, 86, 165, 0.10)";
const HOVER_WASH = "rgba(60, 86, 165, 0.09)";
const FRAME_WASH_DARK = "rgba(147, 167, 234, 0.10)";
const HALO_DARK = "rgba(147, 167, 234, 0.14)";

const INK_EDGE = "rgba(17, 17, 17, 0.10)";
const INK_RULE = "rgba(17, 17, 17, 0.12)";
const INK_SHADE = "rgba(17, 17, 17, 0.14)";
const INK_SOFT = "rgba(17, 17, 17, 0.5)";
const INK_FAINT = "rgba(17, 17, 17, 0.38)";
const INK_OFF = "rgba(17, 17, 17, 0.45)";
const INK_TIGHT = "rgba(17, 17, 17, 0.08)";

const DARK_EDGE = "rgba(255,255,255,0.16)";
const DARK_EDGE_TYPE = "rgba(255,255,255,0.18)";
const DARK_HINT = "rgba(242,242,242,0.55)";
const DARK_KEYS = "rgba(242,242,242,0.5)";
const DARK_OFF = "rgba(242,242,242,0.45)";
const DARK_FAINT = "rgba(242,242,242,0.38)";
const DARK_PLACEHOLDER = "rgba(242,242,242,0.4)";

const SANS = "ui-sans-serif, system-ui, -apple-system, sans-serif";
const MONO = "ui-monospace, SFMono-Regular, Menlo, monospace";
const DARK = ":host([data-lahe-scheme='dark']) ";

export const EDIT_STYLE: string = [
  ":host { --accent: " + ACCENT + "; --accent-ink: " + ACCENT_INK + "; }",
  ":host([data-lahe-scheme='dark']) { --accent: " + ACCENT_DARK + "; --accent-ink: " + ACCENT_INK_DARK + "; }",
  ":host, * { box-sizing: border-box; }",
  "." + FRAME_CLASS + " {",
  "  position: fixed;",
  "  pointer-events: none;",
  "  border-radius: 7px;",
  "  border: 1.5px solid var(--accent);",
  "  box-shadow: 0 0 0 4px " + FRAME_HALO + ", 0 6px 20px " + INK_EDGE + ";",
  "  background: " + FRAME_WASH + ";",
  "  transition: opacity 120ms ease;",
  "  z-index: 1;",
  "}",
  "." + BAR_CLASS + " {",
  "  position: fixed;",
  "  pointer-events: auto;",
  "  display: flex;",
  "  align-items: center;",
  "  gap: 8px;",
  "  padding: 5px 8px;",
  "  border-radius: 7px;",
  "  border: 1px solid " + INK_EDGE + ";",
  "  background: " + PAPER + ";",
  "  box-shadow: 0 6px 20px " + INK_SHADE + ", 0 1px 2px " + INK_TIGHT + ";",
  "  font: 12px/1.4 " + SANS + ";",
  "  color: " + INK + ";",
  "  z-index: 2;",
  "}",
  ".lahe-edit-bar__label {",
  "  font-size: 10.5px;",
  "  letter-spacing: 0.08em;",
  "  text-transform: uppercase;",
  "  color: var(--accent-ink);",
  "  white-space: nowrap;",
  "}",
  ".lahe-edit-bar__sep { width: 1px; height: 16px; background: " + INK_RULE + "; }",
  ".lahe-edit-bar__btn {",
  "  border: 1px solid transparent;",
  "  background: transparent;",
  "  border-radius: 5px;",
  "  padding: 3px 7px;",
  "  font: inherit;",
  "  color: inherit;",
  "  cursor: pointer;",
  "}",
  ".lahe-edit-bar__btn:hover { background: " + HOVER_WASH + "; }",
  ".lahe-edit-bar__btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }",
  ".lahe-edit-bar__btn[data-lahe-command='bold'] { font-weight: 700; }",
  ".lahe-edit-bar__btn[data-lahe-command='italic'] { font-style: italic; }",
  ".lahe-edit-bar__hint { color: " + INK_SOFT + "; white-space: nowrap; }",
  DARK + "." + FRAME_CLASS + " { border-color: var(--accent); background: " + FRAME_WASH_DARK + ";",
  "    box-shadow: 0 0 0 4px " + HALO_DARK + ", 0 6px 20px " + BLACK_SHADE + "; }",
  DARK + "." + BAR_CLASS + " { background: " + PAPER_DARK + "; color: " + INK_DARK + "; border-color: " + DARK_EDGE + "; }",
  DARK + ".lahe-edit-bar__label { color: var(--accent-ink); }",
  DARK + ".lahe-edit-bar__hint { color: " + DARK_HINT + "; }",
  DARK + ".lahe-edit-bar__sep { background: " + DARK_EDGE + "; }",
  ".lahe-edit-bar__typewrap { position: relative; display: inline-flex; }",
  ".lahe-edit-bar__type { border-color: " + INK_SHADE + "; min-width: 92px; text-align: left; }",
  ".lahe-edit-bar__type::after { content: ''; display: inline-block; margin-left: 6px; vertical-align: 2px;",
  "  border-left: 3.5px solid transparent; border-right: 3.5px solid transparent; border-top: 4px solid currentColor; opacity: 0.6; }",
  ".lahe-edit-bar__type[aria-expanded='true'] { background: " + HOVER_WASH + "; border-color: var(--accent); }",
  ".lahe-edit-bar__type:disabled { cursor: default; color: " + INK_OFF + "; }",
  ".lahe-edit-bar__type:disabled::after { display: none; }",
  ".lahe-edit-bar__btn:disabled { cursor: default; opacity: 0.45; }",
  ".lahe-edit-bar__btn:disabled:hover { background: transparent; }",
  ".lahe-edit-bar__menu { position: absolute; top: calc(100% + 7px); left: 0; min-width: 236px; z-index: 3;",
  "  display: flex; flex-direction: column; gap: 1px; padding: 5px; background: " + PAPER + ";",
  "  border: 1px solid " + INK_EDGE + "; border-radius: 7px;",
  "  box-shadow: 0 6px 20px " + INK_SHADE + ", 0 1px 2px " + INK_TIGHT + "; }",
  ".lahe-edit-bar__menu[hidden] { display: none; }",
  ".lahe-edit-bar__menu--up { top: auto; bottom: calc(100% + 7px); }",
  ".lahe-edit-bar__row { display: grid; grid-template-columns: 1fr auto 2.2em; gap: 10px; align-items: baseline;",
  "  width: 100%; text-align: left; white-space: nowrap; font: inherit; font-size: 12.5px; color: inherit;",
  "  padding: 6px 9px; border: 0; border-radius: 5px; background: transparent; cursor: pointer; }",
  ".lahe-edit-bar__row:hover, .lahe-edit-bar__row:focus-visible { background: " + HOVER_WASH + "; outline: none; }",
  ".lahe-edit-bar__row[aria-checked='true'] .lahe-edit-bar__rowname { font-weight: 600; color: var(--accent-ink); }",
  ".lahe-edit-bar__row[aria-disabled='true'] { cursor: default; color: " + INK_FAINT + "; background: transparent; }",
  ".lahe-edit-bar__rowkey, .lahe-edit-bar__rowmd { font: 11px/1.4 " + MONO + "; color: " + INK_SOFT + "; }",
  ".lahe-edit-bar__hint[data-lahe-notice='true'] { color: var(--accent-ink); white-space: normal; max-width: 420px; }",
  ".lahe-insert-line { position: fixed; height: 28px; pointer-events: auto; cursor: text; opacity: 0;",
  "  transition: opacity 120ms ease; z-index: 1; }",
  ".lahe-insert-line[data-lahe-show='true'] { opacity: 1; }",
  ".lahe-insert-line:not([data-lahe-show='true']) { pointer-events: none; }",
  ".lahe-insert-line__rule { position: absolute; left: 0; right: 0; top: 13px; border-top: 1.5px solid var(--accent); }",
  ".lahe-insert-line__label { position: absolute; left: 0; top: 5px; padding: 0 7px 0 0; background: " + PAPER + ";",
  "  font: 600 11px/18px " + SANS + "; color: var(--accent); }",
  ".lahe-edit-placeholder { position: fixed; pointer-events: none; color: " + INK_FAINT + "; display: none;",
  "  white-space: nowrap; overflow: hidden; }",
  ".lahe-edit-live { position: fixed; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0);",
  "  clip-path: inset(50%); white-space: nowrap; }",
  "@media (prefers-reduced-motion: reduce) { ." + FRAME_CLASS + ", .lahe-insert-line { transition: none; } }",
  DARK + ".lahe-edit-bar__type { border-color: " + DARK_EDGE_TYPE + "; }",
  DARK + ".lahe-edit-bar__type[aria-expanded='true'] { background: " + HALO_DARK + "; border-color: var(--accent); }",
  DARK + ".lahe-edit-bar__type:disabled { color: " + DARK_OFF + "; }",
  DARK + ".lahe-edit-bar__menu { background: " + PAPER_DARK + "; border-color: " + DARK_EDGE + ";",
  "  box-shadow: 0 6px 20px " + BLACK_SHADE + "; }",
  DARK + ".lahe-edit-bar__row:hover, " + DARK + ".lahe-edit-bar__row:focus-visible { background: " + HALO_DARK + "; }",
  DARK + ".lahe-edit-bar__row[aria-checked='true'] .lahe-edit-bar__rowname { color: var(--accent-ink); }",
  DARK + ".lahe-edit-bar__row[aria-disabled='true'] { color: " + DARK_FAINT + "; }",
  DARK + ".lahe-edit-bar__rowkey, " + DARK + ".lahe-edit-bar__rowmd { color: " + DARK_KEYS + "; }",
  DARK + ".lahe-edit-bar__hint[data-lahe-notice='true'] { color: var(--accent-ink); }",
  DARK + ".lahe-edit-bar__btn:hover, " + DARK + ".lahe-edit-bar__btn:focus-visible { outline-color: var(--accent); }",
  DARK + ".lahe-insert-line__rule { border-top-color: var(--accent); }",
  DARK + ".lahe-insert-line__label { background: " + PAPER_DARK + "; color: var(--accent); }",
  DARK + ".lahe-edit-placeholder { color: " + DARK_PLACEHOLDER + "; }"
].join("\n");
