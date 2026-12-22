/*
 * read-when: A browser-layer unit test needs a small page: elements, text, comments, a range, or a class selector it does not support yet.
 */

const ELEMENT = 1;
const TEXT = 3;
const COMMENT = 8;
const VOID_TAGS: ReadonlySet<string> = new Set(["br", "img", "hr", "input"]);

export type FakeChild = FakeNode | string;

export class FakeNode {
  readonly nodeType: number;
  readonly data: string;
  readonly childNodes: FakeNode[] = [];
  parentNode: FakeElement | null = null;

  constructor(nodeType: number, data: string) {
    this.nodeType = nodeType;
    this.data = data;
  }

  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }

  get nextSibling(): FakeNode | null {
    const siblings = this.parentNode?.childNodes ?? [];
    const at = siblings.indexOf(this);
    return at === -1 ? null : (siblings[at + 1] ?? null);
  }

  get parentElement(): FakeElement | null {
    return this.parentNode;
  }

  get textContent(): string {
    if (this.nodeType === TEXT) return this.data;
    return this.childNodes.map((child) => (child.nodeType === COMMENT ? "" : child.textContent)).join("");
  }

  serialize(): string {
    if (this.nodeType === COMMENT) return "<!--" + this.data + "-->";
    return this.data.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
}

export class FakeElement extends FakeNode {
  readonly tagName: string;
  readonly ownerDocument: FakeDocument;
  readonly attributeMap: Map<string, string>;

  constructor(document: FakeDocument, tag: string, attributes: Readonly<Record<string, string>>) {
    super(ELEMENT, "");
    this.ownerDocument = document;
    this.tagName = tag.toUpperCase();
    this.attributeMap = new Map(Object.entries(attributes));
  }

  get id(): string {
    return this.attributeMap.get("id") ?? "";
  }

  getAttribute(name: string): string | null {
    return this.attributeMap.get(name) ?? null;
  }

  hasAttribute(name: string): boolean {
    return this.attributeMap.has(name);
  }

  setAttribute(name: string, value: string): void {
    this.attributeMap.set(name, value);
  }

  removeAttribute(name: string): void {
    this.attributeMap.delete(name);
  }

  get elements(): FakeElement[] {
    return this.childNodes.filter((child): child is FakeElement => child instanceof FakeElement);
  }

  get firstElementChild(): FakeElement | null {
    return this.elements[0] ?? null;
  }

  get nextElementSibling(): FakeElement | null {
    const siblings = this.parentNode?.elements ?? [];
    const at = siblings.indexOf(this);
    return at === -1 ? null : (siblings[at + 1] ?? null);
  }

  get innerHTML(): string {
    return this.childNodes.map((child) => child.serialize()).join("");
  }

  override serialize(): string {
    const tag = this.tagName.toLowerCase();
    const attributes = [...this.attributeMap].map(([name, value]) => " " + name + '="' + value + '"').join("");
    const open = "<" + tag + attributes + ">";
    return VOID_TAGS.has(tag) ? open : open + this.innerHTML + "</" + tag + ">";
  }

  append(...children: FakeChild[]): void {
    for (const child of children) {
      const node = typeof child === "string" ? new FakeNode(TEXT, child) : child;
      node.parentNode?.remove(node);
      node.parentNode = this;
      this.childNodes.push(node);
    }
  }

  remove(child: FakeNode): void {
    const at = this.childNodes.indexOf(child);
    if (at !== -1) this.childNodes.splice(at, 1);
    child.parentNode = null;
  }

  matches(selector: string): boolean {
    if (selector.startsWith(".")) return (this.getAttribute("class") ?? "").split(" ").includes(selector.slice(1));
    return this.tagName.toLowerCase() === selector;
  }

  closest(selector: string): FakeElement | null {
    if (this.matches(selector)) return this;
    return this.parentNode?.closest(selector) ?? null;
  }

  querySelectorAll(selector: string): FakeElement[] {
    return this.elements.flatMap((child) => (child.matches(selector) ? [child] : []).concat(child.querySelectorAll(selector)));
  }

  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

function pathOf(node: FakeNode): number[] {
  const parent = node.parentNode;
  return parent === null ? [] : [...pathOf(parent), parent.childNodes.indexOf(node)];
}

function order(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0);
    if (difference !== 0) return Math.sign(difference);
  }
  return Math.sign(a.length - b.length);
}

export class FakeRange {
  point: number[] = [];

  setStart(node: FakeNode, offset: number): void {
    this.point = [...pathOf(node), offset];
  }

  collapse(toStart: boolean): void {
    if (!toStart) throw new Error("the fake range only collapses to its start");
  }

  comparePoint(node: FakeNode, offset: number): number {
    return order([...pathOf(node), offset], this.point);
  }
}

export class FakeDocument {
  readonly body: FakeElement;

  constructor() {
    this.body = new FakeElement(this, "body", {});
  }

  createRange(): FakeRange {
    return new FakeRange();
  }

  element(tag: string, attributes: Readonly<Record<string, string>> = {}, ...children: FakeChild[]): FakeElement {
    const made = new FakeElement(this, tag, attributes);
    made.append(...children);
    return made;
  }

  comment(text: string): FakeNode {
    return new FakeNode(COMMENT, text);
  }

  querySelectorAll(selector: string): FakeElement[] {
    return this.body.querySelectorAll(selector);
  }
}
