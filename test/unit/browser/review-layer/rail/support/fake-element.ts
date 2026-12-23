/*
 * read-when: Testing a rail module that writes to nodes, where each write has to be counted.
 */

export interface FakeElement {
  textContent: string | null;
  hidden: boolean;
  readonly writes: () => number;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  getBoundingClientRect(): { readonly x: number; readonly y: number; readonly width: number; readonly height: number; readonly top: number };
}

export function fakeElement(): FakeElement {
  const attributes = new Map<string, string>();
  let text: string | null = "";
  let hidden = false;
  let writes = 0;
  return {
    get textContent() {
      return text;
    },
    set textContent(next: string | null) {
      writes += 1;
      text = next;
    },
    get hidden() {
      return hidden;
    },
    set hidden(next: boolean) {
      writes += 1;
      hidden = next;
    },
    writes: () => writes,
    getAttribute: (name) => attributes.get(name) ?? null,
    setAttribute: (name, value) => {
      writes += 1;
      attributes.set(name, value);
    },
    removeAttribute: (name) => {
      writes += 1;
      attributes.delete(name);
    },
    getBoundingClientRect: () => ({ x: 1, y: 2, width: 3, height: 4, top: 2 })
  };
}
