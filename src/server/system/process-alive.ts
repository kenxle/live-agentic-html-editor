/*
 * read-when: Changing how Lahe decides whether the process that left a lock or a build folder is still running.
 */

export function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return !(error instanceof Error && "code" in error && error.code === "ESRCH");
  }
}
