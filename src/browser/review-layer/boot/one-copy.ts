/*
 * read-when: Lahe starts twice on one page, or not at all after a teardown.
 */

export interface CopyMarks {
  readonly isBooted: () => boolean;
  readonly isStarting: () => boolean;
  readonly setStarting: (starting: boolean) => void;
}
export interface LoadingPage {
  readonly readyState: string;
  addEventListener(type: "DOMContentLoaded", run: () => void, options: { readonly once: true }): void;
}
export interface Copy {
  readonly publish: () => void;
  readonly start: () => void;
}
export type Turn = "run now" | "run when parsed" | "another copy runs";

export function takeTurn(marks: CopyMarks, page: LoadingPage, copy: Copy): Turn {
  if (marks.isBooted() || marks.isStarting()) return "another copy runs";
  copy.publish();
  if (page.readyState !== "loading") {
    copy.start();
    return "run now";
  }
  marks.setStarting(true);
  page.addEventListener(
    "DOMContentLoaded",
    () => {
      marks.setStarting(false);
      copy.start();
    },
    { once: true }
  );
  return "run when parsed";
}
