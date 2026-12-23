/*
 * read-when: Changing or reading a color of the rail, light or dark.
 */

import { CARD_CSS } from "./card-css.ts";
import { FOOT_CSS } from "./foot-css.ts";
import { FRAME_CSS } from "./frame-css.ts";
import { HEAD_CSS } from "./head-css.ts";
import { TOAST_CSS } from "./toast-css.ts";

export const RAIL_TOKENS: string = [
  "--ink:#15171c;--ink-soft:#565e6d;--ink-faint:#868f9f;--paper:#fff;--surface:#f6f7f9;",
  "--sunken:#eef0f4;--line:#e2e5eb;--line-soft:#eceef2;--accent:#3c56a5;--accent-ink:#2c3f7d;",
  "--accent-wash:rgba(60,86,165,.09);--warn:#8d5715;--warn-wash:rgba(180,120,30,.12);--bad:#c4372c;",
  "--good:#2c6f52;--shadow:0 1px 2px rgba(18,20,26,.06),0 14px 34px rgba(18,20,26,.13);",
  "--draft-wash:#fdf8ef;--draft-line:#ecdcbe;",
  "--you-wash:color-mix(in srgb,var(--accent) 9%,var(--paper));",
  "--radius:14px;--radius-sm:10px"
].join("");

export const RAIL_TOKENS_DARK: string = [
  "--ink:#e9ebf0;--ink-soft:#a8b0be;--ink-faint:#7b8496;--paper:#1c2028;--surface:#14171c;",
  "--sunken:#0f1216;--line:#2c313b;--line-soft:#242932;--accent:#93a7ea;",
  "--accent-ink:#b7c4f2;--accent-wash:rgba(147,167,234,.22);--warn:#dfae6a;--bad:#ef7a6f;",
  "--warn-wash:rgba(223,174,106,.14);--good:#7fc4a2;",
  "--draft-wash:#26221b;--draft-line:#3b3327;",
  "--you-wash:color-mix(in srgb,var(--accent) 17%,var(--paper));",
  "--shadow:0 1px 2px rgba(0,0,0,.4),0 16px 40px rgba(0,0,0,.45)"
].join("");

export const RAIL_CSS: string = [
  ":host{all:initial;position:fixed;z-index:2147483000;top:0;right:0;bottom:0;width:0;height:0;",
  "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;",
  RAIL_TOKENS,
  "}",
  ":host([data-lahe-scheme='dark']){",
  RAIL_TOKENS_DARK,
  "}",
  FRAME_CSS,
  HEAD_CSS,
  CARD_CSS,
  FOOT_CSS,
  TOAST_CSS
].join("");
