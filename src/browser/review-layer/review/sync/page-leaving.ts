/*
 * read-when: The last words are lost when a page closes, or a page that stayed behaves as if it had gone.
 */

export interface LeavingWindow {
  addEventListener(type: string, run: (event: Event) => void): void;
  removeEventListener(type: string, run: (event: Event) => void): void;
}

export interface PageLeaving {
  isLeaving: () => boolean;
  personActed: () => void;
  leave: () => void;
  start: () => void;
  stop: () => void;
}

export function createPageLeaving(options: {
  readonly window: LeavingWindow | null;
  readonly onMayLeave: () => void;
  readonly onLeave: () => void;
  readonly onStayed: () => void;
  readonly onRestored: () => void;
}): PageLeaving {
  const { window: win } = options;
  let page: "here" | "may_leave" | "gone" = "here";

  function mayLeave(): void {
    if (page === "here") page = "may_leave";
    options.onMayLeave();
  }

  function leave(): void {
    if (page === "gone") return;
    page = "gone";
    options.onLeave();
  }

  function personActed(): void {
    if (page !== "may_leave") return;
    page = "here";
    options.onStayed();
  }

  function shown(): void {
    if (page !== "gone") {
      personActed();
      return;
    }
    page = "here";
    options.onRestored();
  }

  return {
    isLeaving: () => page !== "here",
    personActed,
    leave,
    start: () => {
      page = "here";
      win?.addEventListener("beforeunload", mayLeave);
      win?.addEventListener("pagehide", leave);
      win?.addEventListener("pageshow", shown);
    },
    stop: () => {
      page = "gone";
      win?.removeEventListener("beforeunload", mayLeave);
      win?.removeEventListener("pagehide", leave);
      win?.removeEventListener("pageshow", shown);
    }
  };
}
