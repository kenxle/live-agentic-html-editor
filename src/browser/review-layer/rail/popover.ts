/*
 * read-when: Something that hangs over the rail does not close, or closes too early.
 */

export type ClosedBy = "button" | "escape" | "outside" | "other";

export interface ListenedTo {
  addEventListener(type: string, listener: (event: Event) => void, capture?: boolean): void;
  removeEventListener(type: string, listener: (event: Event) => void, capture?: boolean): void;
}
export interface Holder {
  contains(node: Node | null): boolean;
}
export interface PopoverOptions {
  readonly doc: ListenedTo;
  readonly shadow: ListenedTo & { readonly host: object };
  readonly owner: Holder;
  readonly button: Holder;
  readonly show: () => void;
  readonly hide: (by: ClosedBy) => void;
  readonly closesOnTab?: boolean;
}
export interface Popover {
  open(): boolean;
  close(by: ClosedBy): boolean;
  isOpen(): boolean;
}
export interface PopoverGroup {
  add(options: PopoverOptions): Popover;
  closeAll(): void;
}

interface Rooted {
  getRootNode(): unknown;
}

function isRooted(node: object): node is Rooted {
  return "getRootNode" in node && typeof node.getRootNode === "function";
}

function hostAround(node: object): object | null {
  if (!isRooted(node)) return null;
  const root = node.getRootNode();
  if (typeof root !== "object" || root === null || !("host" in root)) return null;
  return typeof root.host === "object" ? root.host : null;
}

function cameFromOurTree(event: Event, options: PopoverOptions): boolean {
  const path: readonly unknown[] = event.composedPath();
  if (path.includes(options.owner)) return true;
  for (let host: object | null = options.shadow.host; host; host = hostAround(host)) {
    if (host === event.target || path.includes(host)) return true;
  }
  return false;
}

function isNode(target: EventTarget | null): target is Node {
  return target !== null;
}

export function createPopovers(): PopoverGroup {
  let current: Popover | null = null;

  return {
    add: (options) => {
      let open = false;

      const onDocument = (event: Event): void => {
        if (event.type === "keydown") {
          const key = "key" in event ? event.key : null;
          if (key === "Tab" && options.closesOnTab) popover.close("other");
          if (key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          popover.close("escape");
          return;
        }
        if (!cameFromOurTree(event, options)) popover.close("outside");
      };
      const onShadow = (event: Event): void => {
        const target = isNode(event.target) ? event.target : null;
        if (!options.owner.contains(target)) popover.close("outside");
      };

      const popover: Popover = {
        open: () => {
          if (open) return false;
          current?.close("other");
          open = true;
          current = popover;
          options.show();
          options.doc.addEventListener("pointerdown", onDocument, true);
          options.doc.addEventListener("keydown", onDocument, true);
          options.shadow.addEventListener("pointerdown", onShadow, true);
          return true;
        },
        close: (by) => {
          if (!open) return false;
          open = false;
          if (current === popover) current = null;
          options.doc.removeEventListener("pointerdown", onDocument, true);
          options.doc.removeEventListener("keydown", onDocument, true);
          options.shadow.removeEventListener("pointerdown", onShadow, true);
          options.hide(by);
          return true;
        },
        isOpen: () => open
      };
      return popover;
    },
    closeAll: () => {
      current?.close("other");
    }
  };
}
