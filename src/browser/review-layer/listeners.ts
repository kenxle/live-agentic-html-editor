/*
 * read-when: Binding or clearing an event listener in the review layer, or when handlers pile up after the page re-renders.
 */

export const GROUP = {
  DOCUMENT: "document",
  OVERLAY: "overlay",
  NAVIGATION: "navigation",
  STORAGE: "storage",
  NETWORK: "network",
  COMMENTS: "comments",
  EDITING: "editing",
  INTERACTION: "interaction",
  PRESENT: "present",
  CHOICES: "choices"
} as const;
export type ListenerGroup = (typeof GROUP)[keyof typeof GROUP];

export type ListenerOptions = boolean | { readonly capture?: boolean; readonly passive?: boolean; readonly once?: boolean };
export interface ListenerTarget<Ev> {
  addEventListener(type: string, handler: (event: Ev) => void, options?: ListenerOptions): void;
  removeEventListener(type: string, handler: (event: Ev) => void, options?: ListenerOptions): void;
}
export interface ListenerHandle {
  off(): void;
}
export interface ListenerRegistry {
  on<Ev>(
    target: ListenerTarget<Ev>,
    type: string,
    handler: (event: Ev) => void,
    options: ListenerOptions | undefined,
    group: ListenerGroup
  ): ListenerHandle;
  offGroup(group: ListenerGroup): number;
  offAll(): number;
  count(group?: ListenerGroup): number;
  groups(): Partial<Record<ListenerGroup, number>>;
}

interface Entry {
  readonly group: ListenerGroup;
  unbind(): void;
}

function canListen(target: unknown): boolean {
  return typeof target === "object" && target !== null && "addEventListener" in target && typeof target.addEventListener === "function";
}

function isFunction(value: unknown): boolean {
  return typeof value === "function";
}

function isEventType(value: unknown): boolean {
  return typeof value === "string" && value !== "";
}

export function createRegistry(): ListenerRegistry {
  const entries: Entry[] = [];

  function remove(entry: Entry): void {
    const at = entries.indexOf(entry);
    if (at === -1) return;
    entries.splice(at, 1);
    try {
      entry.unbind();
    } catch {
      return;
    }
  }

  function removeWhere(matches: (entry: Entry) => boolean): number {
    const doomed = entries.filter(matches);
    doomed.forEach(remove);
    return doomed.length;
  }

  return {
    on(target, type, handler, options, group) {
      if (!canListen(target)) throw new TypeError("listeners.on: target must support addEventListener");
      if (!isEventType(type)) throw new TypeError("listeners.on: type must be a non-empty string");
      if (!isFunction(handler)) throw new TypeError("listeners.on: handler must be a function");
      target.addEventListener(type, handler, options);
      const entry: Entry = {
        group,
        unbind() {
          target.removeEventListener(type, handler, options);
        }
      };
      entries.push(entry);
      return {
        off() {
          remove(entry);
        }
      };
    },
    offGroup(group) {
      return removeWhere((entry) => entry.group === group);
    },
    offAll() {
      return removeWhere(() => true);
    },
    count(group) {
      if (group === undefined) return entries.length;
      return entries.filter((entry) => entry.group === group).length;
    },
    groups() {
      const seen: Partial<Record<ListenerGroup, number>> = {};
      for (const entry of entries) seen[entry.group] = (seen[entry.group] ?? 0) + 1;
      return seen;
    }
  };
}

export const shared: ListenerRegistry = createRegistry();

export function on<Ev>(
  target: ListenerTarget<Ev>,
  type: string,
  handler: (event: Ev) => void,
  options: ListenerOptions | undefined,
  group: ListenerGroup
): ListenerHandle {
  return shared.on(target, type, handler, options, group);
}

export function count(group?: ListenerGroup): number {
  return shared.count(group);
}
