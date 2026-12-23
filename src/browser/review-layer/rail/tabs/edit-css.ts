/*
 * read-when: Changing how an edit's row looks.
 */

export const EDIT_CSS: string = [
  ".lahe-edits{display:flex;flex-direction:column;gap:8px}",
  ".lahe-edits__pair{display:flex;flex-direction:column;gap:4px;border-left:2px solid var(--line);padding-left:9px}",
  ".lahe-edits[data-kind='edit'] .lahe-edits__pair{border-left-color:var(--accent)}",
  ".lahe-edits__before,.lahe-edits__after{font-size:12.5px;line-height:1.45;white-space:pre-wrap;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}",
  ".lahe-edits__before{color:var(--ink-faint);text-decoration:line-through;text-decoration-thickness:1px}",
  ".lahe-edits__after{color:var(--ink)}",
  ".lahe-edits__after[data-empty='true']{color:var(--ink-soft);font-style:italic}",
  ".lahe-edits[data-kind='format_only'] .lahe-edits__before{text-decoration:none;color:var(--ink)}",
  ".lahe-edits[data-kind='format_only'] .lahe-edits__after{display:none}",
  ".lahe-edits__structure{font-size:11.5px;color:var(--ink-soft);font-family:ui-monospace,SFMono-Regular,Menlo,monospace}",
  ".lahe-edits__structure:empty{display:none}",
  ".lahe-edits__said{font-size:11px;line-height:1.35;color:var(--ink-faint);margin-bottom:-5px}",
  ".lahe-edits__said:empty{display:none}",
  ".lahe-edits__run{display:flex;flex-direction:column;gap:2px}",
  ".lahe-edits__run[hidden]{display:none}",
  ".lahe-edits__run-first{margin:0;font-size:13px;line-height:1.4;color:var(--ink);font-weight:550}",
  ".lahe-edits__run-second{margin:0;font-size:12.5px;line-height:1.45;color:var(--ink-soft)}",
  ".lahe-edits__blocks{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:5px}",
  ".lahe-edits__blocks[hidden]{display:none}",
  ".lahe-edits__block{display:flex;flex-direction:column;gap:1px;border-left:2px solid var(--accent);padding-left:9px}",
  ".lahe-edits__block[data-lahe-run-block='moved']{border-left-color:var(--line)}",
  ".lahe-edits__block-label{font-size:11px;line-height:1.35;font-weight:600;color:var(--ink-faint)}",
  ".lahe-edits__block-words{font-size:12.5px;line-height:1.45;color:var(--ink);white-space:pre-wrap;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}",
  ".lahe-edits__pair[hidden]{display:none}",
  ".lahe-edits__failed{font-size:11.5px;color:var(--warn);background:var(--warn-wash);border-radius:7px;padding:5px 8px;margin:0}",
  ".lahe-edits__failed:empty{display:none}"
].join("");
