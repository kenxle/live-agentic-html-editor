/*
 * read-when: Changing how threads, questions or the follow-up box look.
 */

import { CARD_ASKING_ATTR, CARD_UNSEEN_ATTR } from "../rail-names.ts";

export const DONE_CSS: string = [
  ".lahe-done-row{display:flex;flex-direction:column;gap:8px}",
  ".lahe-done-row .lahe-done-said:empty{display:none}",
  ".lahe-done-row .cardacts:empty{display:none}",
  ".lahe-done-row .turn:has(> .lahe-done-said:empty){display:none}",
  ".lahe-thread{display:flex;flex-direction:column;gap:8px}",
  ".lahe-thread-round,.lahe-round-turns,.lahe-thread-pending{display:flex;flex-direction:column;gap:8px}",
  ".lahe-thread-round[data-lahe-open='false']{display:none}",
  ".lahe-thread-earlier{align-self:center;display:inline-flex;align-items:center;gap:5px;min-height:24px;padding:2px 10px;border-radius:999px;font-size:11px;font-weight:550;color:var(--ink-faint);background:none;border:0;cursor:pointer}",
  ".lahe-thread-earlier:hover{color:var(--ink-soft);background:var(--sunken)}",
  ".lahe-thread-earlier:focus-visible{outline:2px solid var(--accent);outline-offset:1px}",
  ".lahe-thread-earlier svg{width:10px;height:10px;transform:rotate(0deg);transition:transform 120ms ease}",
  ".lahe-thread-earlier[aria-expanded='true'] svg{transform:rotate(90deg)}",
  "@media (prefers-reduced-motion:reduce){.lahe-thread-earlier svg{transition:none}}",
  ".lahe-followup{display:flex;flex-direction:column;gap:7px;padding-top:8px}",
  ".lahe-followup textarea{box-sizing:border-box;width:100%;min-height:72px;resize:vertical;border:1px solid var(--line);border-radius:7px;padding:8px 9px;background:var(--paper);color:var(--ink);font:inherit;line-height:1.4}",
  ".lahe-followup textarea:focus{outline:2px solid var(--accent);outline-offset:1px}",
  ".lahe-followup [data-lahe-locked='true']{opacity:.55;cursor:not-allowed}",
  ".lahe-followup .cardacts{justify-content:flex-end}",
  ".lahe-ask .lahe-ask-who{color:var(--accent-ink)}",
  ".lahe-ask .lahe-ask-name{color:var(--accent-ink);font-weight:650}",
  ".lahe-ask .lahe-ask-dot{width:6px;height:6px;border-radius:50%;background:var(--accent);flex:none;align-self:center}",
  ".lahe-ask.turn .lahe-ask-text.bubble{font-size:14.5px;line-height:1.45;background:var(--accent-wash);border:2px solid var(--accent)}",
  ".lahe-ask .lahe-ask-fixes,.lahe-ask .lahe-ask-acts{align-self:stretch}",
  ".card[" + CARD_ASKING_ATTR + "='true']{order:-1;border-color:var(--accent)}",
  ".lahe-ask .lahe-ask-acts{justify-content:flex-start}",
  ".lahe-ask .lahe-ask-fixes{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}",
  ".lahe-ask .lahe-fix{font-size:13px;line-height:1.4;color:var(--ink);overflow-wrap:anywhere;border-top:1px solid var(--line);padding-top:6px}",
  ".lahe-ask .lahe-fix-where{display:block;font-size:11px;font-weight:600;color:var(--ink-faint)}",
  ".lahe-ask .lahe-fix-from{text-decoration:line-through;color:var(--ink-faint);white-space:pre-wrap}",
  ".lahe-ask .lahe-fix-to{white-space:pre-wrap}",
  ".lahe-ask .lahe-ask-acts [hidden]{display:none}",
  ".card[" + CARD_UNSEEN_ATTR + "='true']{border-color:var(--accent)}"
].join("");
