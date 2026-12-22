/*
 * read-when: Writing a test that fails when some code does far too much work, on a machine that may be busy.
 */

export function cpuMs(work: () => void): number {
  const before = process.cpuUsage();
  work();
  const used = process.cpuUsage(before);
  return (used.user + used.system) / 1000;
}
