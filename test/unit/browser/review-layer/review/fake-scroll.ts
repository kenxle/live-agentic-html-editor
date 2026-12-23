/*
 * read-when: A test of the reload modules needs a page that scrolls, with timers and listeners it can run by hand.
 */

import { fakeTab } from "./fake-tab.ts";
import type { FakeTab, FakeTabStorage } from "./fake-tab.ts";
import { TreeDocument } from "./fake-tree.ts";

type Listener = () => void;

export interface ScrollTarget {
  readonly left: number;
  readonly top: number;
  readonly behavior: "instant";
}

export interface ScrollDocument extends TreeDocument {
  readonly readyState: string;
}

export interface ScrollTab extends FakeTab {
  readonly document: ScrollDocument;
  scrollX: number;
  scrollY: number;
  readonly innerHeight: number;
  readonly history: { scrollRestoration: "auto" | "manual" };
  scrollTo(target: ScrollTarget): void;
  addEventListener(type: string, run: Listener): void;
  setTimeout(run: Listener, ms: number): number;
}

export interface ScrollPage {
  readonly window: ScrollTab;
  readonly timeline: string[];
  place(block: number, top: number): void;
  pageShow(): void;
  runTimers(): void;
}

export function scrollPage(
  options: {
    readonly words?: readonly string[];
    readonly tab?: FakeTabStorage;
    readonly href?: string;
    readonly hash?: string;
    readonly navigationType?: string;
    readonly y?: number;
  } = {}
): ScrollPage {
  const timeline: string[] = [];
  const shown: Listener[] = [];
  const timers: Listener[] = [];
  const document = Object.assign(new TreeDocument(), { readyState: "loading" });
  document.paragraphs(...(options.words ?? []));
  let restoration: "auto" | "manual" = "auto";
  const window: ScrollTab = {
    ...fakeTab({
      ...(options.tab === undefined ? {} : { storage: options.tab }),
      ...(options.href === undefined ? {} : { href: options.href }),
      ...(options.hash === undefined ? {} : { hash: options.hash }),
      ...(options.navigationType === undefined ? {} : { navigationType: options.navigationType })
    }),
    document,
    scrollX: 31,
    scrollY: options.y ?? 907,
    innerHeight: 800,
    history: {
      get scrollRestoration() {
        return restoration;
      },
      set scrollRestoration(value) {
        restoration = value;
        timeline.push("restoration:" + value);
      }
    },
    scrollTo: (target) => {
      timeline.push("scroll:" + String(target.left) + "," + String(target.top) + ":" + target.behavior);
      window.scrollX = target.left;
      window.scrollY = target.top;
    },
    addEventListener: (type, run) => {
      if (type === "pageshow") shown.push(run);
    },
    setTimeout: (run, ms) => {
      timeline.push("timer:" + String(ms));
      return timers.push(run);
    }
  };
  return {
    window,
    timeline,
    place: (block, top) => {
      const element = document.body.elements[block];
      if (element !== undefined) element.box = { top, width: 600, height: 20 };
    },
    pageShow: () => {
      for (const run of shown.splice(0)) run();
    },
    runTimers: () => {
      for (const run of timers.splice(0)) run();
    }
  };
}
