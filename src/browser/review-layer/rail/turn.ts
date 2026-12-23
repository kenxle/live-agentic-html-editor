/*
 * read-when: Changing a turn of a conversation, or the list of changed files under a name.
 */

import { captionTimeLabel, fullTime } from "./time-words.ts";

export type MakeElement = (tag: string, className?: string, text?: string) => HTMLElement;

export interface TurnNames {
  readonly cap?: string;
  readonly who?: string;
  readonly time?: string;
  readonly text?: string;
  readonly files?: string;
  readonly file?: string;
}

export interface TurnOptions {
  readonly side: "you" | "agent";
  readonly who?: string | null;
  readonly at?: string | null;
  readonly text?: string;
  readonly bubble?: HTMLElement;
  readonly files?: readonly unknown[] | null | undefined;
  readonly names?: TurnNames;
}

export interface Turn {
  readonly cap: HTMLElement;
  readonly who: HTMLElement;
  readonly time: HTMLElement | null;
  readonly bubble: HTMLElement;
  readonly files: HTMLElement | null;
}

let fileLists = 0;

function withName(base: string, extra: string | undefined): string {
  return extra ? base + " " + extra : base;
}

function fileList(make: MakeElement, files: readonly string[], names: TurnNames): HTMLElement {
  fileLists += 1;
  const list = make("div", withName("turn__files", names.files));
  list.id = "lahe-turn-files-" + String(fileLists);
  list.setAttribute("role", "tooltip");
  const count = files.length === 1 ? "Changed 1 file" : "Changed " + String(files.length) + " files";
  list.appendChild(make("div", "turn__fileshead", count));
  for (const file of files) list.appendChild(make("div", withName("turn__file", names.file), file));
  return list;
}

export function fillTurn(host: HTMLElement, make: MakeElement, options: TurnOptions): Turn {
  const names = options.names ?? {};
  host.classList.add("turn");
  host.setAttribute("data-side", options.side === "agent" ? "agent" : "you");
  const cap = make("div", withName("turn__cap", names.cap));
  const files = Array.isArray(options.files)
    ? options.files.filter((file): file is string => typeof file === "string" && file !== "")
    : [];
  const hasFiles = files.length > 0;
  const who = hasFiles
    ? make("button", withName("turn__who turn__who--files", names.who), options.who || "")
    : make("span", withName("turn__who", names.who), options.who || "");
  if (hasFiles) who.setAttribute("type", "button");
  cap.appendChild(who);
  let time: HTMLElement | null = null;
  if (options.at) {
    time = make("time", withName("turn__time", names.time), captionTimeLabel(options.at));
    time.setAttribute("datetime", options.at);
    const full = fullTime(options.at);
    if (full !== null) time.setAttribute("title", full);
    cap.appendChild(time);
  }
  let list: HTMLElement | null = null;
  if (hasFiles) {
    list = fileList(make, files, names);
    cap.appendChild(list);
    who.setAttribute("aria-describedby", list.id);
  }
  host.appendChild(cap);
  const bubble =
    options.bubble ?? make("div", withName("bubble", names.text), options.text ?? "");
  if (options.bubble) {
    bubble.classList.add("bubble");
    if (names.text) bubble.classList.add(names.text);
  }
  host.appendChild(bubble);
  return { cap, who, time, bubble, files: list };
}

export function setTurnTime(time: Element | null | undefined, at: string | null | undefined): void {
  if (!time) return;
  time.textContent = captionTimeLabel(at);
  if (!at) {
    time.removeAttribute("datetime");
    time.removeAttribute("title");
    return;
  }
  time.setAttribute("datetime", at);
  const full = fullTime(at);
  if (full !== null) time.setAttribute("title", full);
  else time.removeAttribute("title");
}
