/*
 * read-when: Typing in an open edit reads too much, or a page change is not noticed.
 */

import { BEFORE_MORPH_EVENTS } from "./morph-frameworks.ts";
import { LAYER, noteCaret, repairOpenEdit, snapshotAfterTyping, useLayers, veto } from "./protect.ts";
import type { ProtectionLayer } from "./protect.ts";
import type { Touched } from "./run-snapshot.ts";

export interface GuardOptions {
  readonly document?: Document;
  readonly layers?: ProtectionLayer | readonly ProtectionLayer[];
  readonly onRestore?: (element: Element) => void;
}
export interface PageGuard {
  readonly layers: readonly ProtectionLayer[];
  uninstall(): void;
}

const ALL_LAYERS: readonly ProtectionLayer[] = Object.values(LAYER);

let installed: PageGuard | null = null;

function layersFrom(asked: ProtectionLayer | readonly ProtectionLayer[] | undefined): readonly ProtectionLayer[] {
  const layers = [asked ?? ALL_LAYERS].flat();
  for (const layer of layers) {
    if (!ALL_LAYERS.includes(layer)) {
      throw new Error("protect.install: unknown layer " + JSON.stringify(layer) + ", expected one of " + ALL_LAYERS.join(", "));
    }
  }
  return layers;
}

function isNode(target: EventTarget | null): target is Node {
  return target !== null && "nodeType" in target;
}

function isElement(target: EventTarget | null): target is Element {
  return target !== null && "tagName" in target;
}

function touchedBy(changes: readonly MutationRecord[]): Touched {
  const touched = new Set<Node>();
  for (const change of changes) {
    for (let node: Node | null = change.target; node && !touched.has(node); node = node.parentNode) touched.add(node);
  }
  return touched;
}

export function install(options: GuardOptions = {}): PageGuard {
  const layers = layersFrom(options.layers);
  const doc = options.document ?? ("document" in globalThis ? document : null);
  if (!doc) throw new Error("protect.install: there is no document to install into");
  uninstall();
  const onRestore = options.onRestore ?? (() => undefined);

  const observer = "MutationObserver" in globalThis ? new MutationObserver((changes) => { check(changes); }) : null;

  const check = (changes: readonly MutationRecord[]): void => {
    try {
      repairOpenEdit(observer ? touchedBy([...changes, ...observer.takeRecords()]) : "all", onRestore);
    } finally {
      observer?.takeRecords();
    }
  };
  const onBeforeMorph = (event: Event): void => {
    if (isElement(event.target)) veto(event.target, event);
  };
  const onTyping = (event: Event): void => {
    if (!isNode(event.target)) return;
    let taken: readonly MutationRecord[] = [];
    const isOnPage = snapshotAfterTyping(event.target, () => {
      if (!observer) return "all";
      taken = observer.takeRecords();
      return touchedBy(taken);
    });
    if (!isOnPage && taken.length > 0) queueMicrotask(() => { check([]); });
  };
  const onCaretMoved = (): void => {
    const waiting = observer?.takeRecords() ?? [];
    if (observer && waiting.length === 0) noteCaret();
    else check(waiting);
  };

  const heard: (readonly [string, (event: Event) => void])[] = [];
  if (layers.includes(LAYER.VETO)) heard.push(...BEFORE_MORPH_EVENTS.map((name) => [name, onBeforeMorph] as const));
  if (layers.includes(LAYER.SNAPSHOT_RESTORE)) {
    heard.push(["input", onTyping], ["keyup", onTyping], ["selectionchange", onCaretMoved], ["pointerup", onCaretMoved]);
    observer?.observe(doc.documentElement, { childList: true, characterData: true, subtree: true });
  }
  for (const [name, run] of heard) doc.addEventListener(name, run, true);
  useLayers(layers);

  const guard: PageGuard = {
    layers,
    uninstall: () => {
      for (const [name, run] of heard) doc.removeEventListener(name, run, true);
      observer?.disconnect();
      if (installed !== guard) return;
      installed = null;
      useLayers(ALL_LAYERS);
    }
  };
  installed = guard;
  return guard;
}

export function uninstall(): void {
  installed?.uninstall();
}
