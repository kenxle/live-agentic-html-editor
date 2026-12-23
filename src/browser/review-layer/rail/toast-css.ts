/*
 * read-when: Changing how a toast looks or moves.
 */

export const TOAST_CSS: string = [
  ".toasts{position:fixed;top:16px;right:16px;pointer-events:none;display:flex;",
  "flex-direction:column;align-items:flex-end;gap:8px;",
  "width:min(560px,calc(100vw - 32px))}",
  ".toasts[hidden]{display:none}",
  ".toast{pointer-events:auto;width:100%;display:flex;align-items:flex-start;gap:8px;",
  "padding:10px 11px;background:var(--paper);color:var(--ink);text-align:left;",
  "border:1px solid var(--line);",
  "border-radius:var(--radius-sm);box-shadow:var(--shadow);cursor:pointer;",

  "-webkit-user-select:none;user-select:none;touch-action:pan-y}",
  ".toast:hover{background:var(--surface)}",
  ".toast[data-lahe-dragging='true']{cursor:grabbing;box-shadow:var(--shadow),0 0 0 1px var(--accent)}",

  "@keyframes lahe-toast-in{from{opacity:0;transform:translateX(24px)}to{opacity:1;transform:none}}",
  "@keyframes lahe-toast-fade{from{opacity:0}to{opacity:1}}",
  ".toast{animation:lahe-toast-in 200ms cubic-bezier(.2,.7,.3,1) both}",

  ".toast[data-lahe-leaving='true']{opacity:0;transform:translateX(24px);pointer-events:none;",
  "transition:opacity 120ms ease-in,transform 120ms ease-in}",

  "@media (prefers-reduced-motion:reduce){",
  ".toast{animation:lahe-toast-fade 160ms ease-out both}",
  ".toast[data-lahe-leaving='true']{transform:none;transition:opacity 120ms ease-in}}",
  ".toast__body{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}",
  ".toast__label{font-size:11px;font-weight:700;letter-spacing:.09em;text-transform:uppercase;",
  "color:var(--accent-ink)}",

  ".toast__text{font-size:15px;line-height:1.45;color:var(--ink);overflow-wrap:anywhere;",
  "white-space:pre-line}",

  ".toast__about{font-size:12.5px;line-height:1.35;color:var(--ink-soft);",
  "border-left:3px solid var(--ink-faint);padding-left:9px;margin-top:2px;",
  "white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
  ".toast__about:empty{display:none}",
  ".toast__x{flex:none;width:20px;height:20px;border-radius:6px;color:var(--ink-faint);",
  "display:flex;align-items:center;justify-content:center;font-size:13px;line-height:1}",
  ".toast__x:hover{background:var(--sunken);color:var(--ink)}",

  ".toast__more{pointer-events:none;font-size:11px;color:var(--ink-faint);padding:0 4px}",
  ".toast__more[hidden]{display:none}"
].join("");
