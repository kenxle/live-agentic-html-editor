/*
 * read-when: Changing lahe install or uninstall, or when the helper does not start at login.
 */

import { USAGE } from "../install/install-parts.ts";
import type { InstallSeams } from "../install/install-parts.ts";
import { runInstall, runUninstall } from "../install/run-install.ts";
import { streamsOf } from "../server/command.ts";
import type { Command, RunOptions } from "../server/command.ts";

export type InstallOptions = RunOptions & InstallSeams;

export { USAGE };

export function run(argv: readonly string[], options: InstallOptions = {}): Promise<number> {
  return runInstall(argv, streamsOf(options), options);
}

export const uninstall: Command = {
  USAGE,
  run: (argv: readonly string[], options: InstallOptions = {}) => runUninstall(argv, streamsOf(options), options)
};
