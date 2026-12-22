/*
 * read-when: Changing how the Library makes an element, or how text reaches one.
 */

export type AttributeValue = string | boolean | null;
export type Child = Node | string | null;

export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Readonly<Record<string, AttributeValue>>,
  children: readonly Child[] = []
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === null || value === false) continue;
    node.setAttribute(name, value === true ? "" : value);
  }
  node.append(...children.filter((child) => child !== null));
  return node;
}

export function button(label: string, attributes: Readonly<Record<string, AttributeValue>>): HTMLButtonElement {
  return element("button", { type: "button", class: "lib-btn", ...attributes }, [label]);
}

export function breakAtSlashes(path: string): readonly Child[] {
  return path
    .split("/")
    .flatMap((part, i, all) => (i < all.length - 1 ? [part + "/", document.createElement("wbr")] : [part]));
}
