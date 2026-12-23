/*
 * read-when: A test of the page scan needs a tree of elements whose reads can be counted.
 */

export interface Reads {
  text: number;
  attribute: number;
  queries: number;
}

export interface Box {
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export class TreeElement {
  readonly nodeType = 1;
  readonly tagName: string;
  readonly id = "";
  parentNode: TreeElement | null = null;
  readonly elements: TreeElement[] = [];
  box: Box = { top: 0, width: 600, height: 20 };
  private readonly attributes: ReadonlyMap<string, string>;
  private readonly words: string;
  private readonly reads: Reads;

  constructor(reads: Reads, tag: string, words: string, attributes: Readonly<Record<string, string>>) {
    this.reads = reads;
    this.tagName = tag.toUpperCase();
    this.words = words;
    this.attributes = new Map(Object.entries(attributes));
  }

  get parentElement(): TreeElement | null {
    return this.parentNode;
  }

  get previousElementSibling(): TreeElement | null {
    const siblings = this.parentNode?.elements ?? [];
    return siblings[siblings.indexOf(this) - 1] ?? null;
  }

  get nextElementSibling(): TreeElement | null {
    const siblings = this.parentNode?.elements ?? [];
    return siblings[siblings.indexOf(this) + 1] ?? null;
  }

  get textContent(): string {
    this.reads.text += 1;
    return this.allWords();
  }

  allWords(): string {
    return this.words + this.elements.map((child) => child.allWords()).join(" ");
  }

  getAttribute(name: string): string | null {
    this.reads.attribute += 1;
    return this.attributes.get(name) ?? null;
  }

  has(name: string): boolean {
    return this.attributes.has(name);
  }

  contains(other: unknown): boolean {
    let node = other instanceof TreeElement ? other : null;
    while (node !== null) {
      if (node === this) return true;
      node = node.parentNode;
    }
    return false;
  }

  getClientRects(): Box[] {
    return [this.box];
  }

  getBoundingClientRect(): Box & { readonly bottom: number } {
    return { ...this.box, bottom: this.box.top + this.box.height };
  }

  add(...children: TreeElement[]): this {
    for (const child of children) {
      child.parentNode = this;
      this.elements.push(child);
    }
    return this;
  }

  under(): TreeElement[] {
    return this.elements.flatMap((child) => [child, ...child.under()]);
  }
}

export class TreeDocument {
  readonly reads: Reads = { text: 0, attribute: 0, queries: 0 };
  readonly body: TreeElement;

  constructor() {
    this.body = this.element("body");
  }

  element(tag: string, words = "", attributes: Readonly<Record<string, string>> = {}): TreeElement {
    return new TreeElement(this.reads, tag, words, attributes);
  }

  paragraphs(...words: readonly string[]): this {
    this.body.add(...words.map((text) => this.element("p", text)));
    return this;
  }

  querySelector(selector: string): TreeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  querySelectorAll(selector: string): TreeElement[] {
    this.reads.queries += 1;
    const parts = selector.split(",");
    return [this.body, ...this.body.under()].filter((el) =>
      parts.some((part) => (part.startsWith("[") ? el.has(part.slice(1, -1)) : el.tagName === part))
    );
  }
}
