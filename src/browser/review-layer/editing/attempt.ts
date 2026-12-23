/*
 * read-when: An error in one step of opening, drawing or ending an edit stops the steps after it, or is not on the console.
 */

export function attempt<T>(run: () => T, otherwise: T): T {
  try {
    return run();
  } catch (error) {
    queueMicrotask(() => {
      throw error;
    });
    return otherwise;
  }
}

export function attemptEach(...steps: readonly (() => unknown)[]): void {
  for (const step of steps) attempt<unknown>(step, null);
}
