/*
 * read-when: An undone deletion does not go back to its place.
 */

export interface TakenBlock {
  readonly block: Element;
  readonly parent: Node;
  readonly next: Node | null;
}

const taken = new Map<string, TakenBlock>();

export function keepTaken(id: string, block: TakenBlock): void {
  taken.set(id, block);
}

export function takenBlock(id: string): TakenBlock | null {
  return taken.get(id) ?? null;
}

export function forgetTaken(id: string): void {
  taken.delete(id);
}
