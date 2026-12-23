/*
 * read-when: Changing what the comment box holds, or what a key or button in it does.
 */

import { KIND } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import { GESTURE, gestureFor } from "../../../domain/gestures.ts";
import type { SendKey } from "../../../domain/gestures.ts";
import { paintSendButton } from "../rail/send-button.ts";
import { createBoxDrag } from "./box-drag.ts";
import { createBoxFit } from "./box-fit.ts";
import type { BoxFit } from "./box-fit.ts";
import { placeBeside } from "./box-place.ts";
import type { Corner } from "./box-size.ts";
import { boxButtons, boxNodes, styleOwnRoot } from "./box-nodes.ts";
import type { CommentSession } from "./comment-session.ts";
import { caretToEnd, plainTextOf } from "./note-text.ts";

export type Placement = "anchored" | "inline" | "in-note";
export interface BoxReport {
  readonly width: number;
  readonly height: number;
  readonly top: number;
  readonly left: number;
  readonly dragged: boolean;
  readonly sendDisabled: boolean | null;
  readonly input: { readonly width: number; readonly height: number } | null;
  readonly grip: { readonly x: number; readonly y: number; readonly width: number; readonly height: number } | null;
}
export interface CommentHandle {
  readonly id: string;
  readonly item: Item;
  readonly node: HTMLElement | null;
  readonly input: HTMLElement | null;
  readonly placement: Placement;
  focus: () => HTMLElement | null;
  type: (words: string) => Item;
  markReady: () => Item | null;
  commit: () => Item | null;
  commitReword: () => Item | null;
  close: () => Item | null;
  size: () => BoxReport | null;
}
export interface OpenBox extends CommentHandle {
  takeDown: () => void;
  discard: () => void;
  replace: () => boolean;
  holdsFocus: () => boolean;
  words: () => string;
}
export interface BoxHost {
  readonly document: Document | null;
  readonly window: Window | null;
  readonly sendKey: () => SendKey;
  readonly isHeld: () => boolean;
  readonly surface: () => ShadowRoot | null;
  readonly passage: (id: string) => Range | null;
  readonly remove: (id: string) => boolean;
  readonly closed: (id: string) => void;
  readonly left: () => void;
  readonly pick: { readonly isActive: () => boolean; readonly start: () => void; readonly stop: () => void };
}

interface Field {
  readonly node: HTMLElement | null;
  readonly input: HTMLElement | null;
  readonly placement: Placement;
  read: () => string;
  write: (words: string) => void;
  refit: () => void;
  removeNodes: () => void;
  report: () => BoxReport | null;
  replace: () => boolean;
}

interface Actions {
  readonly type: (words: string) => void;
  readonly commit: () => void;
  readonly escape: () => void;
  readonly pick: () => void;
}

interface KeyLike {
  readonly key: string;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly isComposing: boolean;
  readonly keyCode: number;
  preventDefault: () => void;
}

const INPUT_METHOD_KEY_CODE = 229;
function keyHandler(host: BoxHost, field: () => Field, actions: Actions): (event: KeyLike) => void {
  return (event) => {
    const got = gestureFor({
      type: "keydown",
      key: event.key,
      metaKey: event.metaKey,
      ctrlKey: event.ctrlKey,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      isComposing: event.isComposing || event.keyCode === INPUT_METHOD_KEY_CODE,
      sendKey: host.sendKey(),
      inCommentBox: true
    });
    const { gesture } = got;
    if (gesture !== GESTURE.MARK_READY && gesture !== GESTURE.CANCEL && gesture !== GESTURE.ENTER_ELEMENT_PICK) return;
    if (got.preventDefault) event.preventDefault();
    if (gesture === GESTURE.MARK_READY) {
      if (field().read().trim()) actions.commit();
    } else if (gesture === GESTURE.ENTER_ELEMENT_PICK) {
      actions.pick();
    } else if (host.pick.isActive()) {
      host.pick.stop();
    } else {
      actions.escape();
    }
  };
}

function detachedField(placement: Placement): Field {
  return {
    node: null,
    input: null,
    placement,
    read: () => "",
    write: () => undefined,
    refit: () => undefined,
    removeNodes: () => undefined,
    report: () => null,
    replace: () => false
  };
}

interface Drawing {
  readonly item: Item;
  readonly host: BoxHost;
  readonly range: Range | null;
  readonly inside: HTMLElement | null;
  readonly actions: Actions;
  readonly remove: () => void;
}

function sizeReport(
  node: HTMLElement,
  input: HTMLElement,
  extras: { readonly grip: HTMLElement; readonly send: HTMLButtonElement; readonly dragged: boolean } | null
): BoxReport | null {
  if (!node.isConnected) return null;
  const { width, height, top, left } = node.getBoundingClientRect();
  const field = input.getBoundingClientRect();
  const strip = extras?.grip.getBoundingClientRect();
  return {
    width,
    height,
    top,
    left,
    dragged: extras?.dragged ?? false,
    sendDisabled: extras?.send.disabled ?? null,
    input: { width: field.width, height: field.height },
    grip: strip ? { x: strip.x, y: strip.y, width: strip.width, height: strip.height } : null
  };
}

function drawBox(page: Document, view: Window, drawing: Drawing): Field {
  const { item, host, range, inside, actions } = drawing;
  const placement: Placement = inside ? "inline" : "anchored";
  const surface = inside ? null : host.surface();
  const parent = inside ?? surface;
  if (inside) styleOwnRoot(page, inside);

  const { node, grip, input } = boxNodes(page, item, placement);
  const fitting: BoxFit = createBoxFit({ box: node, field: input, moves: placement === "anchored", window: view });
  node.append(fitting.mirror);

  const { send, remove } = boxButtons(page, node, { remove: drawing.remove, send: actions.commit });
  paintSendButton(send, host.isHeld(), "Send");

  let dragged: Corner | null = null;
  const fit = (mayShrink: boolean): void => {
    const size = fitting.fit({ mayShrink, corner: dragged });
    if (size && dragged) dragged = { top: size.top, left: size.left };
  };
  const paintSendable = (): void => {
    const empty = !input.value.trim();
    send.disabled = empty;
    if (item.kind === KIND.NOTE) remove.hidden = empty;
  };

  input.addEventListener("input", () => {
    actions.type(input.value);
  });
  input.addEventListener("keydown", keyHandler(host, () => drawn, actions));
  input.addEventListener("blur", () => {
    fit(true);
    host.left();
  });
  if (placement === "anchored") {
    createBoxDrag({
      box: node,
      grip,
      window: view,
      onMove: (corner) => {
        dragged = corner;
      }
    });
  }

  parent?.append(node);
  if (surface) placeBeside(node, range, surface, view);

  const drawn: Field = {
    node,
    input,
    placement,
    read: () => input.value,
    write: (words) => {
      if (input.value !== words) input.value = words;
    },
    refit: () => {
      paintSendable();
      fit(false);
    },
    removeNodes: () => {
      node.remove();
    },
    report: () => sizeReport(node, input, { grip, send, dragged: dragged !== null }),
    replace: () => {
      if (placement !== "anchored" || dragged || !node.isConnected) return false;
      const passage = host.passage(item.id) ?? range;
      const root = host.surface();
      if (!passage || !root) return false;
      placeBeside(node, passage, root, view);
      return true;
    }
  };
  drawn.refit();
  return drawn;
}

function handleOver(session: CommentSession, host: BoxHost, field: Field, close: () => Item | null): OpenBox {
  const { input } = field;
  const id = session.item().id;
  const holdsFocus = (): boolean => {
    if (!input) return false;
    const root = input.getRootNode();
    return (root instanceof ShadowRoot || root instanceof Document) && root.activeElement === input;
  };

  const type = (words: string): Item => {
    field.write(words);
    const next = session.type(words);
    field.refit();
    return next;
  };

  const commit = (): Item | null => {
    const next = session.send();
    if (!next) return null;
    if (field.placement !== "in-note" || !holdsFocus()) close();
    return next;
  };

  return {
    id,
    get item() {
      return session.item();
    },
    node: field.node,
    input,
    placement: field.placement,
    focus: () => {
      input?.focus();
      if (input && field.placement === "in-note" && host.window) caretToEnd(input, host.window);
      return input;
    },
    type,
    markReady: session.send,
    commit,
    commitReword: session.settle,
    close,
    size: field.report,
    takeDown: () => {
      if (field.placement === "in-note") field.removeNodes();
      session.settle();
      field.removeNodes();
      host.closed(id);
      host.left();
    },
    discard: field.removeNodes,
    replace: field.replace,
    holdsFocus,
    words: field.read
  };
}

function closer(session: CommentSession, host: BoxHost, field: () => Field): () => Item | null {
  return () => {
    if (!session.settle()) return null;
    const id = session.item().id;
    field().removeNodes();
    host.closed(id);
    host.left();
    return session.item();
  };
}

export function openCommentBox(options: {
  readonly session: CommentSession;
  readonly host: BoxHost;
  readonly range: Range | null;
  readonly inside: HTMLElement | null;
}): OpenBox {
  const { session, host, range, inside } = options;
  const item = session.item();
  const close = closer(session, host, () => field);
  const actions: Actions = {
    type: (words) => handle.type(words),
    commit: () => handle.commit(),
    escape: () => {
      if (field.placement === "inline") field.input?.blur();
      else close();
    },
    pick: () => {
      host.pick.start();
    }
  };
  const field: Field =
    host.document && host.window
      ? drawBox(host.document, host.window, {
          item,
          host,
          range,
          inside,
          actions,
          remove: () => {
            host.remove(item.id);
          }
        })
      : detachedField(inside ? "inline" : "anchored");
  const handle = handleOver(session, host, field, close);
  return handle;
}

export function openNoteSession(options: {
  readonly session: CommentSession;
  readonly host: BoxHost;
  readonly note: HTMLElement;
}): OpenBox {
  const { session, host, note } = options;
  const off: (() => void)[] = [];
  const field: Field = {
    ...detachedField("in-note"),
    node: note,
    input: note,
    report: () => sizeReport(note, note, null),
    read: () => plainTextOf(note),
    write: (words) => {
      if (plainTextOf(note) !== words) note.textContent = words;
    },
    removeNodes: () => {
      for (const stop of off.splice(0)) stop();
    }
  };
  const close = closer(session, host, () => field);
  const leaveNote = (): void => {
    if (!session.leave()) return;
    field.removeNodes();
    host.closed(session.item().id);
    host.left();
    note.blur();
  };
  const actions: Actions = {
    type: (words) => handle.type(words),
    commit: () => handle.commit(),
    escape: leaveNote,
    pick: () => {
      leaveNote();
      host.pick.start();
    }
  };
  const handle = handleOver(session, host, field, close);

  const listen = <K extends keyof HTMLElementEventMap>(type: K, run: (event: HTMLElementEventMap[K]) => void): void => {
    note.addEventListener(type, run);
    off.push(() => {
      note.removeEventListener(type, run);
    });
  };
  listen("input", () => {
    handle.type(plainTextOf(note));
  });
  listen("keydown", keyHandler(host, () => field, actions));
  listen("focusout", () => {
    close();
  });
  return handle;
}
