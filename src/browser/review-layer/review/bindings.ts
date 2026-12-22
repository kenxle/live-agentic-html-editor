/*
 * read-when: A record forgets where it was, or keeps an old element alive.
 */

export interface Bindings<E> {
  bind(id: string, element: E): void;
  of(id: string): E | null;
  live(id: string): E | null;
  ids(): readonly string[];
  forget(id: string): void;
}

export function createBindings<E extends { readonly isConnected: boolean }>(): Bindings<E> {
  const elements = new Map<string, E>();
  return {
    bind(id: string, element: E): void {
      elements.set(id, element);
    },
    of(id: string): E | null {
      return elements.get(id) ?? null;
    },
    live(id: string): E | null {
      const element = elements.get(id);
      return element?.isConnected ? element : null;
    },
    ids(): readonly string[] {
      return [...elements.keys()];
    },
    forget(id: string): void {
      elements.delete(id);
    }
  };
}
