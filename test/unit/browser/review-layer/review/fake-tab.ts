/*
 * read-when: A test of the reload modules needs a window: an address, a tab storage and how the page was reached.
 */

export interface FakeTabStorage {
  readonly values: Map<string, string>;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function tabStorage(refuse = false): FakeTabStorage {
  const values = new Map<string, string>();
  const allow = (): void => {
    if (refuse) throw new Error("denied");
  };
  return {
    values,
    getItem: (key) => {
      allow();
      return values.get(key) ?? null;
    },
    setItem: (key, value) => {
      allow();
      values.set(key, value);
    },
    removeItem: (key) => {
      allow();
      values.delete(key);
    }
  };
}

export interface FakeTab {
  readonly location: { href: string; pathname: string; hash: string };
  readonly sessionStorage: FakeTabStorage;
  readonly performance: { readonly timeOrigin?: number; now?(): number; getEntriesByType(type: string): readonly unknown[] };
}

export function fakeTab(
  options: {
    readonly href?: string;
    readonly hash?: string;
    readonly navigationType?: string;
    readonly refuse?: boolean;
    readonly storage?: FakeTabStorage;
    readonly askedAt?: number;
    readonly timeOrigin?: number;
  } = {}
): FakeTab {
  const { askedAt } = options;
  const entries = [{ type: options.navigationType ?? "reload" }];
  return {
    location: { href: options.href ?? "http://a.test/doc.html", pathname: "/doc.html", hash: options.hash ?? "" },
    sessionStorage: options.storage ?? tabStorage(options.refuse),
    performance: {
      ...(askedAt === undefined ? {} : { timeOrigin: options.timeOrigin ?? askedAt, now: () => Date.now() - askedAt }),
      getEntriesByType: () => entries
    }
  };
}
