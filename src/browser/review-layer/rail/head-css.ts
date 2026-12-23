/*
 * read-when: Changing how the head, its menu, the tabs, the panes or the search and filter row look.
 */

import { CARDS_COMING_ATTR } from "./coming-order.ts";
import { HAND_EDIT_ATTR } from "./rail-names.ts";

export const HEAD_CSS: string = [
  ".head{position:relative;z-index:3;display:flex;align-items:center;gap:10px;padding:13px 14px 12px;",
  "border-bottom:1px solid var(--line-soft)}",

  ".markwrap{position:relative;display:flex;align-items:center;justify-content:center;",
  "width:17px;height:17px;margin:-4px;flex:none}",
  ".markwrap[data-lahe-copy='true']{cursor:pointer}",
  ".markwrap[data-lahe-tip]:hover::after{content:attr(data-lahe-tip);position:absolute;left:0;",
  "top:calc(100% + 6px);width:260px;padding:8px 10px;border-radius:7px;background:#15171c;color:#fff;",
  "font-size:11.5px;font-weight:500;line-height:1.45;white-space:pre-line;z-index:10;",
  "box-shadow:0 6px 18px rgba(0,0,0,.25);pointer-events:none}",
  ".mark{width:9px;height:9px;border-radius:50%;background:var(--ink-faint);flex:none;",
  "box-sizing:border-box;cursor:default}",
  ".mark[data-status='stored']{background:var(--good)}",
  ".mark[data-status='kept_unconfirmed']{border-radius:2px;width:8px;height:8px}",

  ".mark[data-status='kept_locally']{background:linear-gradient(#fff,#fff) center/62% 2px no-repeat,var(--bad);",
  "border-radius:0;width:12px;height:12px;",
  "clip-path:polygon(30% 0,70% 0,100% 30%,100% 70%,70% 100%,30% 100%,0 70%,0 30%)}",

  ".mark[data-agent='working']{background:var(--accent);animation:lahe-mark-pulse 1.6s ease-out infinite}",
  "@keyframes lahe-mark-pulse{0%{box-shadow:0 0 0 0 color-mix(in srgb,var(--accent) 55%,transparent)}",
  "70%{box-shadow:0 0 0 6px color-mix(in srgb,var(--accent) 0%,transparent)}",
  "100%{box-shadow:0 0 0 0 color-mix(in srgb,var(--accent) 0%,transparent)}}",
  "@media (prefers-reduced-motion:reduce){.mark[data-agent='working']{animation:none;",
  "box-shadow:0 0 0 3px var(--accent-wash)}}",
  ".mark[data-agent='absent'],.mark[data-agent='no_agent']{background:transparent;border:1.5px solid var(--ink-faint)}",
  ".mark[data-loud='true']{background:var(--warn);border:0;border-radius:0;width:11px;height:10px;",
  "clip-path:polygon(50% 0,100% 100%,0 100%)}",
  ".title{font-size:13px;font-weight:600;letter-spacing:-.005em}",
  ".head .spacer{flex:1}",
  ".iconbtn{width:26px;height:26px;border-radius:7px;color:var(--ink-soft);",
  "display:flex;align-items:center;justify-content:center;font-size:14px}",
  ".iconbtn:hover{background:var(--surface);color:var(--ink)}",
  ".iconbtn[aria-expanded='true']{background:var(--surface);color:var(--ink)}",

  ".pdfwrap{position:relative;display:flex;flex:none}",
  ".pdfbtn svg{width:16px;height:16px;display:block}",
  ".pdfbtn:disabled{opacity:.4;cursor:default;background:none;color:var(--ink-soft)}",

  ".menuwrap{position:relative;display:flex;flex:none}",
  ".menu{position:absolute;top:calc(100% + 7px);right:0;min-width:172px;z-index:4;",
  "display:flex;flex-direction:column;gap:1px;padding:5px;background:var(--paper);",
  "border:1px solid var(--line);border-radius:var(--radius-sm);box-shadow:var(--shadow)}",
  ".menu[hidden]{display:none}",
  ".menuitem{display:block;width:100%;text-align:left;white-space:nowrap;font-size:12.5px;",
  "font-weight:500;color:var(--ink);padding:7px 10px;border-radius:7px}",
  ".menuitem:hover{background:var(--surface)}",
  ".menuitem[hidden]{display:none}",

  ".menugroup{position:relative}",
  ".menuitem--group{display:flex;align-items:center;justify-content:space-between;gap:12px}",
  ".menuitem--group::after{content:'›';font-size:14px;line-height:1;color:var(--ink-faint)}",
  ".menuitem--group[aria-expanded='true']{background:var(--surface)}",

  ".submenu{position:fixed;top:auto;right:auto;min-width:190px}",

  ".submenu::before{content:'';position:absolute;top:0;bottom:0;right:-12px;width:12px}",
  ".submenu:not(:has(> .menuitem:not([hidden]))){display:none}",

  ".tabs{display:flex;gap:2px;padding:8px 10px 0;border-bottom:1px solid var(--line-soft)}",
  ".tab{position:relative;padding:6px 10px 10px;font-size:12px;font-weight:500;",
  "color:var(--ink-soft);display:flex;align-items:center;gap:6px}",
  ".tab:hover{color:var(--ink)}",
  ".tab[aria-selected='true']{color:var(--ink);font-weight:600}",
  ".tab[aria-selected='true']::after{content:'';position:absolute;left:8px;right:8px;bottom:-1px;",
  "height:2px;background:var(--accent);border-radius:2px}",
  ".count{font-variant-numeric:tabular-nums;font-size:11px;color:var(--ink-faint);",
  "background:var(--surface);border-radius:999px;padding:1px 6px;min-width:20px;text-align:center}",
  ".tab[aria-selected='true'] .count{color:var(--accent-ink);background:var(--accent-wash)}",

  ".newmark{font-variant-numeric:tabular-nums;font-size:10px;font-weight:700;line-height:1;",
  "color:#fff;background:var(--accent);border-radius:999px;padding:2px 5px;min-width:14px;text-align:center}",
  ":host([data-lahe-scheme='dark']) .newmark{color:#12151a}",
  ".newmark[hidden]{display:none}",

  ".panes{flex:1;overflow:hidden;display:flex;background:var(--surface)}",
  ".pane{flex:1;overflow-y:auto;padding:12px;display:none;flex-direction:column;gap:10px}",
  ".pane[data-current='true']{display:flex}",
  ".empty{color:var(--ink-faint);font-size:12px;padding:18px 4px;text-align:center}",
  ".pane:not(:has(.card:not([data-lahe-blank]))) .empty{display:block}",
  ".pane:has(.card:not([data-lahe-blank])) .empty{display:none}",
  ".pane[" + CARDS_COMING_ATTR + "] :is(.empty,.filterempty,.searchempty){display:none !important}",
  ".card[data-lahe-blank]{display:none}",

  ".empty[data-lahe-empty='page']{text-align:left;padding:14px 6px;flex-direction:column;gap:7px}",
  ".pane:not(:has(.card:not([data-lahe-blank]))) .empty[data-lahe-empty='page']{display:flex}",
  ".empty__title{margin:0;font-size:13px;font-weight:600;color:var(--ink)}",
  ".empty__line{margin:0;font-size:12.5px;line-height:1.45;color:var(--ink-soft)}",

  ".panehead{order:-1;flex:none;display:flex;align-items:center;gap:8px;flex-wrap:wrap}",
  ".pane:not([" + CARDS_COMING_ATTR + "]):not(:has(.card:not([data-lahe-blank]))) .panehead{display:none}",

  ".filterwrap{position:relative;flex:none}",
  ".filterbtn{display:flex;align-items:center;gap:5px;font:inherit;font-size:11.5px;font-weight:550;",
  "line-height:1.3;color:var(--ink-soft);background:var(--paper);border:1px solid var(--line);",
  "border-radius:7px;padding:4px 7px;cursor:pointer}",
  ".filterbtn svg{width:13px;height:13px;flex:none}",
  ".filterbtn:hover{color:var(--ink)}",
  ".filterbtn[data-lahe-filtering='true']{color:var(--accent-ink);border-color:var(--accent);",
  "background:var(--accent-wash)}",
  ".filterbtn:focus-visible{outline:2px solid var(--accent);outline-offset:0}",
  ".filterbtn__label:empty{display:none}",
  ".filter{position:absolute;right:0;top:calc(100% + 4px);z-index:5;display:flex;flex-direction:column;",
  "gap:1px;padding:4px;min-width:124px;background:var(--paper);border:1px solid var(--line);",
  "border-radius:8px;box-shadow:0 6px 18px rgba(18,20,26,.12)}",
  ".filter[hidden]{display:none}",
  ".filter__opt{font-size:12px;font-weight:500;color:var(--ink);padding:5px 10px;text-align:left;",
  "border-radius:5px;line-height:1.3;background:transparent;border:0;font-family:inherit;cursor:pointer}",
  ".filter__opt:hover,.filter__opt:focus-visible{background:var(--sunken);outline:0}",
  ".filter__opt[aria-pressed='true']{color:var(--accent-ink);font-weight:600}",
  ".filter__opt[aria-pressed='true']::before{content:'\\2713\\00a0';}",

  ".search{flex:1 1 110px;min-width:0;box-sizing:border-box;font:inherit;font-size:11.5px;",
  "line-height:1.3;color:var(--ink);background:var(--paper);border:1px solid var(--line);",
  "border-radius:7px;padding:4px 8px;margin:0}",
  ".search::placeholder{color:var(--ink-faint)}",
  ".search:focus-visible{outline:2px solid var(--accent);outline-offset:0}",

  ".card[data-lahe-search-miss],.lahe-rail-othercard[data-lahe-search-miss]{display:none}",
  ".searchempty{color:var(--ink-faint);font-size:12px;padding:18px 4px;text-align:center;",
  "overflow-wrap:anywhere}",
  ".searchempty[hidden]{display:none}",

  ".pane[data-lahe-filter='edits'] .card:not([" + HAND_EDIT_ATTR + "]),",
  ".pane[data-lahe-filter='edits'] [data-lahe-others],",
  ".pane[data-lahe-filter='comments'] .card[" + HAND_EDIT_ATTR + "]{display:none}",

  ".filterempty{display:none;color:var(--ink-faint);font-size:12px;padding:18px 4px;text-align:center}",
  ".pane[data-lahe-filter='edits']:has(.card:not([data-lahe-blank]))",
  ":not(:has(.card[" + HAND_EDIT_ATTR + "]:not([data-lahe-blank]))) .filterempty,",
  ".pane[data-lahe-filter='comments']:has(.card:not([data-lahe-blank]))",
  ":not(:has(.card:not([" + HAND_EDIT_ATTR + "]):not([data-lahe-blank]))) .filterempty{display:block}",

  ".pane[data-lahe-searching] .filterempty{display:none !important}"
].join("");
