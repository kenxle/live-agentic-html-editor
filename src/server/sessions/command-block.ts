/*
 * read-when: Changing the commands `lahe review`, `lahe library` and `lahe session` print for an agent.
 */

import { CLI_EXIT, drainCommand, monitorCommand, shellWord, stateDirFlag } from "../../contract/agent-commands.ts";
import { flagFor, wakeLogPath } from "../store/state-dir.ts";

export function commandBlock(input: { readonly dir: string; readonly session: string }): string {
  const { dir, session } = input;
  if (!dir || !session) throw new Error("agent_sessions.commandBlock: dir and session are required");
  const wake = shellWord(wakeLogPath(dir, session));
  const flag = flagFor(dir);
  const closed = String(CLI_EXIT.SESSION_CLOSED);
  const takenOver = String(CLI_EXIT.SESSION_TAKEN_OVER);
  return (
    "  wake      tail -n 0 -f " + wake + "\n" +
    "            one line per wake. Wait on it with the monitor below, not a tail of your own.\n" +
    "  monitor   " + monitorCommand(session, flag) + "\n" +
    "            Claude Code: one Bash call in the background, timeout 86400000. It waits until there is\n" +
    "            new work, so launch it again after each drain.\n" +
    "            Codex: add --codex. It starts a local watcher and returns; end the turn.\n" +
    "            Real feedback arrives through codex queue in this conversation. Antigravity: a\n" +
    "            background terminal task, never the native schedule timer. It prints work and exits.\n" +
    "  drain     " + drainCommand(session, flag) + "\n" +
    "            handle every item it prints, append replies, repeat until it prints nothing\n" +
    "  close     lahe session close " + session + stateDirFlag(flag) + "\n" +
    "  exits     monitor: 0 work printed, " + closed + " session closed, " + takenOver + " taken over. " +
    closed + " and " + takenOver + " mean stop relaunching.\n"
  );
}
