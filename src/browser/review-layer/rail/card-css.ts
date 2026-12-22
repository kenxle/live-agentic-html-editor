/*
 * read-when: Changing how a card, its chip or a turn of its conversation looks.
 */

import { CARD_ASKING_ATTR, CARD_COLLAPSED_ATTR, CARD_LATE_ATTR, CARD_UNREAD_ATTR } from "./rail-names.ts";

export const CARD_CSS: string = [
  ".card{background:var(--paper);border:1px solid var(--line);border-radius:var(--radius-sm);",
  "padding:11px 12px 12px;display:flex;flex-direction:column;gap:8px;",
  "box-shadow:0 1px 1px rgba(18,20,26,.03)}",

  ".card[data-state='draft']{background:var(--draft-wash);border-color:var(--draft-line)}",
  ".card[data-state='ready']{background:var(--paper);border-color:var(--accent)}",
  ".card[data-state='handled']{background:var(--paper);border-color:var(--line)}",

  ".card[data-state='held']{background:var(--surface);border-color:var(--line);border-style:dashed}",

  ".card[" + CARD_LATE_ATTR + "='true']{background:var(--paper);border-color:var(--warn);",
  "box-shadow:0 0 0 1px var(--warn)}",
  ".card__wait{display:none;font-size:10px;font-weight:600;color:var(--warn);white-space:nowrap;",
  "font-variant-numeric:tabular-nums}",
  ".card[" + CARD_LATE_ATTR + "='true'] .card__wait{display:inline}",

  ".card[" + CARD_LATE_ATTR + "='true'] .card__time{display:none}",
  ".card:focus-within{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-wash)}",
  ".card__top{display:flex;align-items:center;gap:8px}",
  ".card__kind{font-size:10px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;",
  "color:var(--ink-faint)}",

  ".carddisclose{flex:none;position:relative;z-index:1;display:inline-flex;",
  "align-items:center;justify-content:center;width:44px;height:44px;",
  "margin:-12px -10px -12px -12px;padding:0;border:0;background:none;",
  "color:var(--ink-faint);cursor:pointer}",
  ".carddisclose:hover{color:var(--ink-soft)}",
  ".carddisclose:focus-visible{outline:2px solid var(--accent);outline-offset:-10px;border-radius:7px}",

  ".carddisclose svg{width:13px;height:13px;transform:rotate(90deg);",
  "transition:transform 120ms ease}",
  ".card[" + CARD_COLLAPSED_ATTR + "='true'] .carddisclose svg{transform:rotate(0deg)}",
  "@media (prefers-reduced-motion:reduce){.carddisclose svg{transition:none}}",

  ".card__line{display:none;align-items:baseline;gap:7px;min-width:0}",
  ".card[" + CARD_COLLAPSED_ATTR + "='true'] .card__line{display:flex}",
  ".card__linetext{flex:1;min-width:0;font-size:12.5px;color:var(--ink-soft);",
  "white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",

  ".card__tag{flex:none;display:none;font-size:10px;font-weight:700;line-height:1;",
  "letter-spacing:.06em;text-transform:uppercase;border-radius:999px;padding:3px 6px;",
  "color:#fff;background:var(--accent)}",
  ":host([data-lahe-scheme='dark']) .card__tag{color:#12151a}",
  ".card[" + CARD_COLLAPSED_ATTR + "='true'][" + CARD_UNREAD_ATTR + "='true'] .card__tag--new{display:inline-block}",
  ".card[" + CARD_COLLAPSED_ATTR + "='true'][" + CARD_ASKING_ATTR + "='true'] .card__tag--ask{display:inline-block}",

  ".card[" + CARD_COLLAPSED_ATTR + "='true'][" + CARD_ASKING_ATTR + "='true'] .card__tag--new{display:none}",

  ".card[" + CARD_COLLAPSED_ATTR + "='true'] > .card__quote,",
  ".card[" + CARD_COLLAPSED_ATTR + "='true'] > .card__body,",
  ".card[" + CARD_COLLAPSED_ATTR + "='true'] > .card__badges,",
  ".card[" + CARD_COLLAPSED_ATTR + "='true'] > .agent,",
  ".card[" + CARD_COLLAPSED_ATTR + "='true'] > .card__continuation,",
  ".card[" + CARD_COLLAPSED_ATTR + "='true'] > .card__notice{display:none}",
  ".card[" + CARD_COLLAPSED_ATTR + "='true']{gap:6px;padding-bottom:10px}",
  ".card__top .spacer{flex:1}",
  ".card__time,.agent__time{font-size:10px;color:var(--ink-faint);font-variant-numeric:tabular-nums;white-space:nowrap}",
  ".card__state{font-size:10px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;",
  "padding:2px 7px;border-radius:999px;background:var(--surface);color:var(--ink-soft)}",
  ".card__state[data-state='ready']{background:var(--accent-wash);color:var(--accent-ink)}",
  ".card__state[data-state='handled']{color:var(--good);background:transparent;",
  "border:1px solid currentColor}",
  ".card__state[data-state='not_handled']{color:var(--warn);background:var(--warn-wash)}",
  ".card__state[data-state='refused']{color:var(--warn);background:var(--warn-wash)}",

  ".statewrap{position:relative;display:inline-flex;flex:none}",
  ".card__state[role='button']{cursor:pointer}",
  ".card__state[role='button']:hover,.card__state[aria-expanded='true']{box-shadow:inset 0 0 0 1px currentColor}",
  ".card__state[role='button']:focus-visible{outline:2px solid var(--accent);outline-offset:2px}",
  ".statewrap[data-lahe-tip]:hover::after{content:attr(data-lahe-tip);position:absolute;right:0;",
  "top:calc(100% + 6px);width:200px;padding:8px 10px;border-radius:7px;background:#15171c;color:#fff;",
  "font-size:11.5px;font-weight:500;line-height:1.45;white-space:pre-line;z-index:10;text-transform:none;",
  "letter-spacing:normal;box-shadow:0 6px 18px rgba(0,0,0,.25);pointer-events:none}",
  ".statewrap[data-lahe-open='true']::after{display:none}",
  ".statemenu{min-width:150px;z-index:11}",

  ".card__quote{font-size:12px;color:var(--ink-soft);border-left:3px solid var(--ink-faint);",
  "padding-left:9px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}",

  ".card__quote[data-lahe-more='true']{cursor:pointer}",
  ".card__quote[data-lahe-more='true']:hover{color:var(--ink)}",
  ".card__quote[data-lahe-more='true']:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:3px}",
  ".card__quote[data-lahe-quote-open='true']{display:block;-webkit-line-clamp:unset;overflow:visible}",
  ".card__body{font-size:13.5px;line-height:1.5;color:var(--ink);display:flex;",
  "flex-direction:column;gap:8px}",
  ".card__body:empty{display:none}",
  ".card__continuation:empty{display:none}",

  ".card__body textarea,.card__body input[type='text']{width:100%;border:0;background:transparent;",
  "resize:none;min-height:3.2em;font:inherit;font-size:13.5px;line-height:1.5;color:var(--ink);",
  "outline:0;padding:0}",
  ".card__body textarea::placeholder{color:var(--ink-faint)}",

  ".cardacts{display:flex;align-items:center;gap:7px;flex-wrap:wrap}",
  ".cardacts:not(:has(> :not([hidden]))){display:none}",
  ".cardact[hidden]{display:none}",

  ".cardact[data-lahe-act='send']{margin-left:auto}",
  ".cardacts:empty{display:none}",
  ".cardact{font-size:11.5px;font-weight:550;color:var(--ink-soft);border:1px solid var(--line);",
  "border-radius:7px;padding:3px 9px;background:var(--paper)}",
  ".cardact:hover{color:var(--ink);background:var(--surface)}",
  ".cardact--quiet{border-color:transparent;background:none;padding:3px 5px}",
  ".cardact--quiet:hover{background:var(--surface);border-color:var(--line-soft)}",

  ".card[data-state='handled'] .card__body > [data-lahe-active-row]{display:none}",

  ".card__badges{display:flex;flex-direction:column;gap:5px}",
  ".card__badges:empty{display:none}",
  ".badge{font-size:12px;color:var(--warn);background:var(--warn-wash);border-radius:7px;",
  "padding:6px 8px}",
  ".card__notice{font-size:12px;color:var(--ink-faint)}",
  ".card__notice:empty{display:none}",

  ".turn{display:flex;flex-direction:column;gap:3px;width:88%;min-width:0}",
  ".turn[data-side='you']{align-self:flex-end;align-items:flex-end}",
  ".turn[data-side='agent']{align-self:flex-start;align-items:flex-start}",
  ".turn__cap{align-self:stretch;position:relative;display:flex;align-items:baseline;gap:6px;",
  "min-width:0;padding:0 2px;font-size:11px;line-height:1.35;color:var(--ink-faint)}",
  ".turn[data-side='you'] .turn__cap{justify-content:flex-end}",
  ".turn__who{font-weight:600;color:var(--ink-soft);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;",
  "min-width:0}",
  ".turn__time{flex:none;font-variant-numeric:tabular-nums;white-space:nowrap}",
  ".bubble{display:block;max-width:100%;min-width:0;padding:7px 11px;border-radius:12px;",
  "border:1px solid transparent;font-size:13.5px;line-height:1.5;color:var(--ink);",
  "white-space:pre-wrap;overflow-wrap:anywhere}",

  ".turn[data-side='you'] .bubble{background:var(--you-wash);border-bottom-right-radius:4px}",

  ".turn[data-side='agent'] .bubble{background:var(--sunken);",
  "border-bottom-left-radius:4px}",

  ".turn__who--files{font-weight:600;color:var(--ink-soft);cursor:help;padding:0;",
  "text-decoration:underline dotted;text-decoration-color:var(--ink-faint);text-underline-offset:2px}",
  ".turn__who--files:hover,.turn__who--files:focus{color:var(--ink)}",
  ".turn__files{display:none;position:absolute;left:0;top:calc(100% + 4px);z-index:6;",
  "width:max-content;max-width:calc(100% / .88);flex-direction:column;gap:3px;",
  "padding:8px 10px;border-radius:7px;background:#15171c;color:#fff;",
  "box-shadow:0 6px 18px rgba(0,0,0,.25);pointer-events:none;",
  "font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;line-height:1.4}",
  ":host([data-lahe-scheme='dark']) .turn__files{background:#0b0d11;border:1px solid var(--line)}",
  ".turn__who--files:hover~.turn__files,.turn__who--files:focus~.turn__files{display:flex}",
  ".turn__fileshead{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;",
  "font-size:10.5px;font-weight:600;color:rgba(255,255,255,.65)}",

  ".turn__file{overflow-wrap:anywhere;word-break:break-word}",

  ".agent:empty{display:none}",
  ".agent.is-loud .bubble{background:var(--accent-wash);border:2px solid var(--accent)}",
  ".agent.is-loud .turn__who{color:var(--accent-ink)}"
].join("");
