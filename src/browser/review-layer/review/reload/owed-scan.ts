/*
 * read-when: The reviewer's own change is marked as the agent's after a reload.
 */

export const SCAN_QUIET_MS = 250;
export interface OwedScan {
  owe: () => void;
  take: () => boolean;
  cancel: () => void;
}

export function createOwedScan(options: {
  readonly clock: { setTimeout(run: () => void, ms: number): number; clearTimeout(timer: number): void };
  readonly scan: () => void;
}): OwedScan {
  const { clock, scan } = options;
  let timer: number | null = null;

  function cancel(): void {
    if (timer !== null) clock.clearTimeout(timer);
    timer = null;
  }

  function run(): void {
    timer = null;
    scan();
  }

  return {
    owe() {
      cancel();
      timer = clock.setTimeout(run, SCAN_QUIET_MS);
    },
    take() {
      if (timer === null) return false;
      cancel();
      scan();
      return true;
    },
    cancel
  };
}
