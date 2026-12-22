/*
 * read-when: Changing how the Library puts new content into the page, or when something on it flickers, loses a caret or moves.
 */

export interface Block {
  readonly key: string;
  readonly drawnFrom: string;
  readonly draw: () => HTMLElement;
  readonly fill?: (node: HTMLElement) => void;
}

export interface BlockDrawer {
  readonly sync: (parent: HTMLElement, blocks: readonly Block[]) => void;
}

interface Drawn {
  readonly key: string;
  readonly drawnFrom: string;
  readonly node: HTMLElement;
}

export function createBlockDrawer(): BlockDrawer {
  const drawn = new WeakMap<Node, Drawn>();

  return {
    sync: (parent, blocks) => {
      const there = new Map<string, Drawn[]>();
      for (const child of parent.childNodes) {
        const record = drawn.get(child);
        if (record === undefined) continue;
        const same = there.get(record.key);
        if (same === undefined) there.set(record.key, [record]);
        else same.push(record);
      }

      const wanted = blocks.map((block) => {
        const record = there.get(block.key)?.shift();
        if (record?.drawnFrom === block.drawnFrom) return { block, node: record.node };
        const node = block.draw();
        drawn.set(node, { key: block.key, drawnFrom: block.drawnFrom, node });
        return { block, node };
      });

      const kept = new Set<Node>(wanted.map((entry) => entry.node));
      for (const child of [...parent.childNodes]) {
        if (!kept.has(child)) child.remove();
      }

      let next: ChildNode | null = parent.firstChild;
      for (const { node } of wanted) {
        if (node === next) next = node.nextSibling;
        else parent.insertBefore(node, next);
      }
      for (const { block, node } of wanted) block.fill?.(node);
    }
  };
}
