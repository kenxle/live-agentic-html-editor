/*
 * read-when: Testing a tab of the rail that builds nodes, or a fake page behaves unlike a real one.
 */

export interface FakeWorld {
  active: FakeNode | null;
  writes: number;
}

interface Fired {
  readonly preventDefault: () => void;
  readonly [field: string]: unknown;
}

const SELECTOR: RegExp = /^([a-z]*)((?:\.[a-zA-Z0-9_-]+)*)((?:\[[a-z-]+(?:=['"]?[^'"\]]*['"]?)?\])*)$/;
const ATTRIBUTE: RegExp = /\[([a-z-]+)(?:=['"]?([^'"\]]*)['"]?)?\]/g;

export class FakeNode {
  readonly world: FakeWorld;
  readonly tagName: string;
  childNodes: FakeNode[] = [];
  parentNode: FakeNode | null = null;
  readonly attributes: Map<string, string> = new Map();
  readonly listeners: Map<string, ((event: Fired) => void)[]> = new Map();
  readonly style: { order: string } = { order: "" };
  private own = "";
  private typed = "";
  id = "";
  title = "";
  selectionStart = 0;
  selectionEnd = 0;
  readOnly = false;
  tabIndex = 0;
  innerHTML = "";

  constructor(world: FakeWorld, tag: string) {
    this.world = world;
    this.tagName = tag.toUpperCase();
  }

  get value(): string {
    return this.typed;
  }
  set value(next: string) {
    this.typed = next;
  }
  get className(): string {
    return this.getAttribute("class") ?? "";
  }
  set className(next: string) {
    this.setAttribute("class", next);
  }
  get hidden(): boolean {
    return this.attributes.has("hidden");
  }
  set hidden(next: boolean) {
    if (next) this.setAttribute("hidden", "");
    else this.removeAttribute("hidden");
  }
  get textContent(): string {
    return this.childNodes.length ? this.childNodes.map((child) => child.textContent).join("") : this.own;
  }
  set textContent(next: string) {
    this.world.writes += 1;
    for (const child of this.childNodes) child.parentNode = null;
    this.childNodes = [];
    this.own = next;
  }
  get children(): readonly FakeNode[] {
    return this.childNodes;
  }
  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }
  get isConnected(): boolean {
    return this.tagName === "BODY" || (this.parentNode?.isConnected ?? false);
  }
  get classList(): { add: (name: string) => void; contains: (name: string) => boolean } {
    return {
      add: (name) => {
        if (!this.className.split(" ").includes(name)) this.className = (this.className + " " + name).trim();
      },
      contains: (name) => this.className.split(" ").includes(name)
    };
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  setAttribute(name: string, value: string): void {
    this.world.writes += 1;
    this.attributes.set(name, value);
  }
  removeAttribute(name: string): void {
    this.world.writes += 1;
    this.attributes.delete(name);
  }
  appendChild(child: FakeNode): FakeNode {
    child.remove();
    this.world.writes += 1;
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }
  insertBefore(child: FakeNode, next: FakeNode | null): FakeNode {
    child.remove();
    this.world.writes += 1;
    child.parentNode = this;
    const at = next === null ? this.childNodes.length : this.childNodes.indexOf(next);
    this.childNodes.splice(at === -1 ? this.childNodes.length : at, 0, child);
    return child;
  }
  append(...children: readonly (FakeNode | string)[]): void {
    for (const child of children) {
      if (typeof child !== "string") {
        this.appendChild(child);
        continue;
      }
      const words = new FakeNode(this.world, "#text");
      words.textContent = child;
      this.appendChild(words);
    }
  }
  removeChild(child: FakeNode): FakeNode {
    this.world.writes += 1;
    this.childNodes = this.childNodes.filter((other) => other !== child);
    child.parentNode = null;
    return child;
  }
  remove(): void {
    this.parentNode?.removeChild(this);
  }

  getElementsByTagName(tag: string): FakeNode[] {
    return this.all().filter((node) => node.tagName === tag.toUpperCase());
  }

  all(): FakeNode[] {
    return this.childNodes.flatMap((child) => [child, ...child.all()]);
  }
  matches(selector: string): boolean {
    const found = SELECTOR.exec(selector);
    if (!found) throw new Error("fake page: unreadable selector " + selector);
    const [, tag, classes, attributes] = found;
    if (tag && this.tagName !== tag.toUpperCase()) return false;
    for (const name of (classes ?? "").split(".").filter(Boolean)) if (!this.classList.contains(name)) return false;
    for (const [, name, value] of (attributes ?? "").matchAll(ATTRIBUTE)) {
      const held = this.getAttribute(name ?? "");
      if (held === null || (value !== undefined && held !== value)) return false;
    }
    return true;
  }
  querySelectorAll(selector: string): FakeNode[] {
    const parts = selector.split(",").map((part) => part.trim());
    return this.all().filter((node) => parts.some((part) => node.matches(part)));
  }
  querySelector(selector: string): FakeNode | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  addEventListener(name: string, run: (event: Fired) => void): void {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), run]);
  }
  fire(name: string, fields: Readonly<Record<string, unknown>> = {}): void {
    const event: Fired = { preventDefault: () => {}, ...fields };
    for (const run of this.listeners.get(name) ?? []) run(event);
  }
  focus(): void {
    this.world.active = this;
  }
  blur(): void {
    if (this.world.active === this) this.world.active = null;
  }
  getRootNode(): { readonly activeElement: FakeNode | null } {
    const world = this.world;
    return {
      get activeElement() {
        return world.active;
      }
    };
  }
}

export interface FakePage {
  readonly world: FakeWorld;
  readonly body: FakeNode;
  createElement(tag: string): FakeNode;
  getElementsByClassName(name: string): FakeNode[];
}

export function fakePage(): FakePage {
  const world: FakeWorld = { active: null, writes: 0 };
  const body = new FakeNode(world, "body");
  return {
    world,
    body,
    createElement: (tag) => new FakeNode(world, tag),
    getElementsByClassName: (name) => body.querySelectorAll("." + name)
  };
}

export function asDocument(page: object): Document {
  if (!isDocument(page)) throw new Error("fake page: no createElement");
  return page;
}

export function asElement(node: object): HTMLElement {
  if (!isElement(node)) throw new Error("fake page: not an element");
  return node;
}

export function asFake(node: object | null | undefined): FakeNode {
  if (!(node instanceof FakeNode)) throw new Error("fake page: not a fake node");
  return node;
}

function isDocument(value: object): value is Document {
  return "createElement" in value;
}

function isElement(value: object): value is HTMLElement {
  return "tagName" in value;
}
