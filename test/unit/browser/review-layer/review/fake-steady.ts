/*
 * read-when: A test of holding a page still needs one whose frames, timers, events and fonts run by hand.
 */

import type { ListenerOptions } from "../../../../../src/browser/review-layer/listeners.ts";
import { scrollPage } from "./fake-scroll.ts";
import type { ScrollDocument, ScrollTab } from "./fake-scroll.ts";

export type ListenOptions = ListenerOptions;

function captures(options: ListenOptions | undefined): boolean {
  return options === true || (typeof options === "object" && options.capture === true);
}

export interface RootElement {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}

export interface SteadyTab extends Omit<ScrollTab, "document" | "addEventListener"> {
  readonly document: ScrollDocument & {
    readonly documentElement: RootElement;
    readonly fonts: { readonly ready: Promise<unknown> };
  };
  matchMedia(query: string): { readonly matches: boolean };
  requestAnimationFrame(run: () => void): number;
  addEventListener(type: string, run: () => void, options?: ListenOptions): void;
  removeEventListener(type: string, run: () => void, options?: ListenOptions): void;
}

export interface SteadyFake {
  readonly window: SteadyTab;
  readonly scrolls: number[];
  style(): string | null;
  moveTo(top: number): void;
  frame(): void;
  run(ms: number): void;
  hasTimer(ms: number): boolean;
  emit(type: string): void;
  listening(): number;
  fontsReady(): Promise<void>;
}

export function steadyFake(options: {
  readonly top: number;
  readonly style?: string | null;
  readonly reduced?: boolean;
}): SteadyFake {
  const base = scrollPage({ words: ["the passage"] });
  const scrolls: number[] = [];
  const frames: (() => void)[] = [];
  const timers: { readonly run: () => void; readonly ms: number }[] = [];
  const listeners = new Map<string, { readonly run: () => void; readonly capture: boolean }>();
  let attribute: string | null = options.style ?? null;
  let settle = (): void => undefined;
  const ready = new Promise<void>((resolve) => {
    settle = () => {
      resolve();
    };
  });
  const moveTo = (top: number): void => {
    base.place(0, top);
  };
  moveTo(options.top);
  const document = Object.assign(base.window.document, {
    documentElement: {
      getAttribute: () => attribute,
      setAttribute: (name: string, value: string) => {
        if (name === "style") attribute = value;
      },
      removeAttribute: () => {
        attribute = null;
      }
    },
    fonts: { ready }
  });
  const window: SteadyTab = {
    ...base.window,
    document,
    matchMedia: () => ({ matches: options.reduced === true }),
    requestAnimationFrame: (run) => frames.push(run),
    setTimeout: (run, ms) => timers.push({ run, ms }),
    scrollTo: (target) => {
      scrolls.push(target.top);
      window.scrollY = target.top;
    },
    addEventListener: (type, run, listen) => {
      listeners.set(type, { run, capture: captures(listen) });
    },
    removeEventListener: (type, run, listen) => {
      const bound = listeners.get(type);
      if (bound?.run === run && bound.capture === captures(listen)) listeners.delete(type);
    }
  };
  return {
    window,
    scrolls,
    style: () => attribute,
    moveTo,
    frame: () => {
      for (const run of frames.splice(0)) run();
    },
    run: (ms) => {
      for (const timer of timers.filter((entry) => entry.ms === ms)) timer.run();
    },
    hasTimer: (ms) => timers.some((entry) => entry.ms === ms),
    emit: (type) => listeners.get(type)?.run(),
    listening: () => [...listeners.keys()].filter((type) => type !== "pageshow").length,
    fontsReady: async () => {
      settle();
      await ready;
    }
  };
}
