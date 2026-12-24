/*
 * read-when: The load stands still, or freezes the page, in one browser.
 */

import type { Breath } from "./loading.ts";

export function pageBreath(win: Window & typeof globalThis): Breath {
  return {
    now: () => win.performance.now(),
    nextTask: (run) => {
      const { port1: mine, port2: other } = new win.MessageChannel();
      const close = (): void => {
        mine.onmessage = null;
        mine.close();
      };
      mine.onmessage = () => {
        close();
        run();
      };
      other.postMessage(null);
      return close;
    }
  };
}
