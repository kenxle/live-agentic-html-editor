/*
 * read-when: A browser-layer unit test needs a small page: elements, text, comments, a range, or a class selector it does not support yet.
 */

const ELEMENT = 1;
const TEXT = 3;
const COMMENT = 8;
const VOID_TAGS: ReadonlySet<string> = new Set(["br", "img", "hr", "input"]);

export type FakeChild = FakeNode | string;

export interface PageCalls {
  getAttribute: number;
  children: number;
  firstChild: number;
  textContent: number;
}

export interface FakeChange {
  readonly type: string;
  readonly attributeName: string | null;
  readonly target: FakeNode;
  readonly addedNodes: readonly FakeNode[];
  readonly removedNodes: readonly FakeNode[];
}

export class FakeObserver {
  private pending: FakeChange[] = [];
  private readonly watchers: Set<FakeObserver>;
  private readonly callback: (changes: readonly FakeChange[]) => void;

  constructor(watchers: Set<FakeObserver>, callback: (changes: readonly FakeChange[]) => void = () => undefined) {
    this.watchers = watchers;
    this.callback = callback;
  }

  deliver(): void {
    const changes = this.takeRecords();
    if (changes.length > 0) this.callback(changes);
  }

  observe(): void {
    this.watchers.add(this);
  }

  record(change: FakeChange): void {
    this.pending.push(change);
  }

  takeRecords(): readonly FakeChange[] {
    const taken = this.pending;
    this.pending = [];
    return taken;
  }

  disconnect(): void {
    this.watchers.delete(this);
  }
}

export interface FakeView {
  readonly MutationObserver: new (callback: (changes: readonly FakeChange[]) => void) => FakeObserver;
}

function textUnder(node: FakeNode): string {
  if (node.nodeType === TEXT) return node.data;
  return node.childNodes.map((child) => (child.nodeType === COMMENT ? "" : textUnder(child))).join("");
}

export class FakeNode {
  readonly nodeType: number;
  data: string;
  readonly childNodes: FakeNode[] = [];
  parentNode: FakeElement | null = null;

  constructor(nodeType: number, data: string) {
    this.nodeType = nodeType;
    this.data = data;
  }

  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }

  get nodeValue(): string | null {
    return this.nodeType === ELEMENT ? null : this.data;
  }

  get isConnected(): boolean {
    const top = this.parentNode;
    return top !== null && (top.tagName === "BODY" || top.isConnected);
  }

  contains(node: FakeNode | null): boolean {
    for (let at = node; at; at = at.parentNode) if (at === this) return true;
    return false;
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
    return textUnder(this);
  }

  serialize(): string {
    if (this.nodeType === COMMENT) return "<!--" + this.data + "-->";
    return this.data.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\u00A0/g, "&nbsp;");
  }
}

export class FakeElement extends FakeNode {
  readonly tagName: string;
  readonly localName: string;
  readonly ownerDocument: FakeDocument;
  readonly attributeMap: Map<string, string>;

  constructor(document: FakeDocument, tag: string, attributes: Readonly<Record<string, string>>) {
    super(ELEMENT, "");
    this.ownerDocument = document;
    this.tagName = tag.toUpperCase();
    this.localName = tag;
    this.attributeMap = new Map(Object.entries(attributes));
  }

  get id(): string {
    return this.attributeMap.get("id") ?? "";
  }

  getAttribute(name: string): string | null {
    this.ownerDocument.calls.getAttribute += 1;
    return this.attributeMap.get(name) ?? null;
  }

  override get firstChild(): FakeNode | null {
    this.ownerDocument.calls.firstChild += 1;
    return this.childNodes[0] ?? null;
  }

  override get textContent(): string {
    this.ownerDocument.calls.textContent += 1;
    return textUnder(this);
  }

  get children(): FakeElement[] {
    this.ownerDocument.calls.children += 1;
    return this.elements;
  }

  get attributes(): { readonly name: string; readonly value: string }[] {
    return [...this.attributeMap].map(([name, value]) => ({ name, value }));
  }

  setText(text: string): void {
    const gone = this.childNodes.splice(0);
    for (const child of gone) child.parentNode = null;
    this.childListChanged([], gone);
    this.append(text);
  }

  private childListChanged(addedNodes: readonly FakeNode[], removedNodes: readonly FakeNode[]): void {
    this.ownerDocument.changed({ type: "childList", attributeName: null, target: this, addedNodes, removedNodes });
  }

  private attributeChanged(attributeName: string): void {
    this.ownerDocument.changed({ type: "attributes", attributeName, target: this, addedNodes: [], removedNodes: [] });
  }

  writeText(node: FakeNode, text: string): void {
    node.data = text;
    this.ownerDocument.changed({ type: "characterData", attributeName: null, target: node, addedNodes: [], removedNodes: [] });
  }

  hasAttribute(name: string): boolean {
    return this.attributeMap.has(name);
  }

  setAttribute(name: string, value: string): void {
    this.attributeMap.set(name, value);
    this.attributeChanged(name);
  }

  removeAttribute(name: string): void {
    this.attributeMap.delete(name);
    this.attributeChanged(name);
  }

  get elements(): FakeElement[] {
    return this.childNodes.filter((child): child is FakeElement => child instanceof FakeElement);
  }

  get firstElementChild(): FakeElement | null {
    return this.elements[0] ?? null;
  }

  get lastElementChild(): FakeElement | null {
    return this.elements.at(-1) ?? null;
  }

  get previousElementSibling(): FakeElement | null {
    const siblings = this.parentNode?.elements ?? [];
    return siblings[siblings.indexOf(this) - 1] ?? null;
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
      this.childListChanged([node], []);
    }
  }

  insert(child: FakeElement, at: number): void {
    child.parentNode?.remove(child);
    child.parentNode = this;
    const before = this.elements[at];
    this.childNodes.splice(before === undefined ? this.childNodes.length : this.childNodes.indexOf(before), 0, child);
    this.childListChanged([child], []);
  }

  remove(child: FakeNode): void {
    const at = this.childNodes.indexOf(child);
    if (at !== -1) this.childNodes.splice(at, 1);
    child.parentNode = null;
    this.childListChanged([], [child]);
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
  readonly calls: PageCalls = { getAttribute: 0, children: 0, firstChild: 0, textContent: 0 };
  readonly watchers: Set<FakeObserver> = new Set<FakeObserver>();
  readonly body: FakeElement;
  defaultView: FakeView | null = null;

  constructor() {
    this.body = new FakeElement(this, "body", {});
  }

  get firstElementChild(): FakeElement {
    return this.body;
  }

  withWindow(): this {
    const watchers = this.watchers;
    this.defaultView = {
      MutationObserver: class extends FakeObserver {
        constructor(callback: (changes: readonly FakeChange[]) => void) {
          super(watchers, callback);
        }
      }
    };
    return this;
  }

  changed(change: FakeChange): void {
    for (const watcher of this.watchers) watcher.record(change);
  }

  endTask(): void {
    for (const watcher of this.watchers) watcher.deliver();
  }

  pageCalls(run: () => void): number {
    const before = this.total();
    run();
    return this.total() - before;
  }

  private total(): number {
    return this.calls.getAttribute + this.calls.children + this.calls.firstChild + this.calls.textContent;
  }

  createRange(): FakeRange {
    return new FakeRange();
  }

  element(tag: string, attributes: Readonly<Record<string, string>> = {}, ...children: FakeChild[]): FakeElement {
    const made = new FakeElement(this, tag, attributes);
    made.append(...children);
    return made;
  }

  text(text: string): FakeNode {
    return new FakeNode(TEXT, text);
  }

  comment(text: string): FakeNode {
    return new FakeNode(COMMENT, text);
  }

  querySelectorAll(selector: string): FakeElement[] {
    return this.body.querySelectorAll(selector);
  }
}
