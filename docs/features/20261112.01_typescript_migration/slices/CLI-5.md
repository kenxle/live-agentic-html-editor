---
read-when: Reviewing or merging slice CLI-5 (lahe install, uninstall, reply and the Stop hook) of the TypeScript migration, or starting CLI-6.
---

# CLI-5: install, reply, and the Stop hook

## Needs the orchestrator before the pull request

- **Read line by line:** `src/cli/install/`, `src/cli/reply/`, `src/cli/hook/`. Security review: `address-setup.ts`, `install-parts.ts`, `login-item-step.ts`.
- **The last code commit, `df2ad556`, is the owner's words** (D32). One revert takes it out. That was tried in a clone, and the cases around it pass. Run `npm run docs:tests` after it.
- **Say yes or no to** the departures 1 to 6 below. They are new behavior that the spec does not spell out, most of it because the brief asks for an answer to every step that fails.
- **On the Mac:** the steps under "What only a Mac can prove".
- **Run `npm run gate`.** `dist/` does not change.

## Outcome

`install.js`, `reply.js` and `hook.js` are a few lines over three folders. `style.js` is as it was, and so is `menubar.js` but for D32.

| Commit | What |
| --- | --- |
| `761b8e53` | `reply/`. Half an answer is taken back |
| `e9285dd5` | `hook/`. A file that cannot be read lets the turn end |
| `68b499a4` | `install/`. D31, an answer to each step that fails, escaped text, `serve`'s `health.api` |
| `dcc391cd` | Docs, the manifest's lines, the spike's path |
| `6287f7bf` | Two tests made sharper, one needless `try` gone |
| `df2ad556` | D32, the owner's words, alone |

## What a person or an agent will notice

- After a failed install, port 80 and `.lahe` are still on at the next one, with no password.
- An install that breaks off before the new login item runs puts the old one back. So does Ctrl-C.
- A failed install names what stays. It said "nothing is left installed" with a forward in place.
- A wrong password does not turn off what was on.
- `lahe uninstall` exits 1 and names the file when it could not remove one. It said that all was done, or ended with a stack trace.
- An agent that runs `lahe reply` again after a full disk does not write its answers twice.

No sentence of section B3 changed.

### New sentences

| When | Words |
| --- | --- |
| Undone, an earlier setup or the icon is there | nothing of this install is left. Still there from an earlier one: the port 80 forward, the .lahe setup, the menu bar icon. `lahe uninstall` takes that out. |
| The same on Linux and Windows | nothing is left installed. What you set up by hand is still there: give the next `lahe install` --port-80 --lahe-names to use it. |
| The old item is back | the login item that was there before is back, and it starts the helper. |
| It could not be put back | the login item that was there before could not be put back (…). Run `lahe install` again, or `lahe uninstall` to start the helper on demand. |
| A file could not be written | the login item could not be written (…). |
| Ctrl-C, or the window closed | stopped half way. Putting back what was there before. |
| `uninstall`, a file stays | still in place, because removing it failed: …. Run `lahe uninstall` to try again. |
| `install --no-menu-bar`, the icon stays | still in place, because removing it failed: …. Run `lahe install --no-menu-bar` again. |
| `reply`, a torn write that cannot be taken back | Part of it is in the file, so look there before you run this again |

## Each step of an install, failing

"Before" is an install in place. "On demand" is a helper that a command started. Each row is a case in `run-install.test.ts`, but for those marked *old*, which other files had.

| Step | Login item afterwards | Files of root | Helper |
| --- | --- | --- | --- |
| Options, terminal, root, state folder, somebody on the port (*old*), a silent helper without an item | untouched | untouched | untouched |
| The old item is out, and somebody takes the port | the old one, byte for byte, loaded | as before | the item's |
| Its helper does not end within a minute | the old one, by the same path as the row above. Not run to its end: only the wait has a case (*old*) | as before | the item starts one |
| The admin password is wrong | the new one | as before; what was on stays on | always on |
| The admin step breaks off half way | the new one | its new files come out | always on |
| Ctrl-C at the password, no second one asked | the old one | as before | the item's |
| `install.json` or the plist cannot be written | the old one | this run's come out, an earlier one's stay | the item's |
| The same with no item before | none | this run's come out | on demand again, if one ran |
| The window closes while the helper starts | the old one | this run's come out | the item's |
| launchd refuses the item, or no helper within two minutes | none, no `install.json` | this run's come out, an earlier one's stay and are named | on demand again, if one ran |
| Taking the root files out fails too | none | named as still in place | the same |
| Putting the old item back fails | none loaded, and it says so | as before | none, and it says what to do |
| The icon cannot be built | the new one | | always on |

**Left as it is, and said by nobody:** a login item of *another* state folder has the same label. An install for a second folder on another port replaces it, as before. If that install then fails after its item was loaded, the first folder's item is gone. Its record remains, and `lahe install` for it mends that.

## Departures from the spec and why

| # | Departure | Why |
| --- | --- | --- |
| 1 | Before the new item runs, a failure puts the old item and record back. I4 has only the way to a helper on demand, which stays for a new item that starts nothing | "Leaves the computer as it was" |
| 2 | Ctrl-C, `SIGTERM` and a closed window undo the install (`interruption.ts`) | Ctrl-C at the password is the likeliest failure of all. It ended the command with the old item gone and the helper stopped |
| 3 | An admin step that fails is looked at: its new files come out. When an earlier setup is there, the option stays on | A half-written forward would load at the next boot. And D31 |
| 4 | `reply`: a write that fails part way is cut back, unless somebody else has written since. A last line without its end is ended first | Y2 on a full disk. Shown on the old code: one answer twice, another torn |
| 5 | The hook is silent when a file cannot be read, apart from one that is not there or holds nonsense | K1, "silent on any doubt". Shown on the old code: it blocked a session that was watched |
| 6 | `uninstall` exits 1 when a file stays, and without `--port` it looks at the recorded port | It asked the usual port, which may be another folder's helper |
| 7 | A label in `install.json` that Lahe does not write is passed over | I5's rule for names. It named the file that `uninstall` removes |
| 8 | `run-reply.ts` and `run-hook.ts` are not in the spec's list | The order, stdin and the exit codes would have stayed in JavaScript. CLI-6 has two lines to write for each |
| 9 | `InstallParts` leaves `wait` open; `removeLoginItem`, `rollBack`, `loadAndWait` and `Written` have other shapes; `revWarnings` takes all drafts; `whyNoReview` is its own function | The log is read once for a batch, not once for each entry. A bad batch for an unknown review is still exit 3 |
| 10 | "The pages port is taken by another program" is said only when no helper of ours is on its own port | Our own slow helper may hold it |
| 11 | In `src/server/`: `visible` of `helper-log.ts` is exported; `rootCommand` has the type `Command` | The escape the brief names; types only |
| 12 | `serve.js` changed by one call | The brief |

## What CLI-6 starts from

- `commands/install.ts`: `runInstall(argv, streams, seams)` and `runUninstall`. `INSTALL_WAIT_MS` is in `install-parts.ts`, for `install_command`'s last case. `reply.ts` and `hook.ts`: `runReply` and `runHook` have the shape of `Command` already.
- `menubar.js` and `style.js` are still to write.
- `test/unit/cli/file-calls.ts` counts file calls. `install/rig.ts` plays launchd, the password and the helper.
- `COMMANDS.uninstall()` has no `USAGE`, as before.

## Findings

1. **The message of a failed admin step prints the whole root script,** some forty lines, before "Sorry, try again". It comes from `answerOf` in `service-manager.ts`. As before.
2. **A root script that ends half way leaves its temp file,** such as `/etc/resolver/lahe.lahe-new`. Nothing reads it. SV1's script.
3. **The old test for a match across two pieces of a transcript never had one.** The new one has.
4. **`lahe uninstall` says "nothing to uninstall" after it took out a forward,** when no record and no item were there. As before.
5. On Windows an undone install ends the task, and that need not end the Node process. `uninstall` stops it by its number; the way back does not. As before.
6. The same reply sent twice on purpose is two lines, as the spec's table says. The server's fold passes over the second when nothing has changed.

**A mistake of mine, on the build machine only.** One early test run gave the install no stand-in for the commands, so the real `sudo` ran the resolver step as root. It made `/etc/resolver/lahe.lahe-new` and stopped there. The rig's types now make that impossible.

## Broken on purpose

47 changes, each in a copy, with the named tests run. 45 fail a test, two of them because the run never ended. The other two:

- One took a safety net away that could not be reached: a `try` around a call that never throws. It is gone.
- The hook's check of a session id for being a safe one. The patterns that find the ids let no unsafe one through, so nothing can show its absence. It stays as the second wall, and because the type needs it. The spec asks for a test that fails without it; there is none.

Two of the 45 passed at first and got a sharper test (`6287f7bf`).

| Rule | Changes |
| --- | --- |
| I1, I5 | no terminal needed; root allowed; any port; any label; the mark not looked for, for all and for the resolver alone; raw text in `install` and in `serve` |
| D31 | the files not asked for port 80, and for `.lahe`; another pages port counts; a wrong password turns it off; an earlier setup comes out |
| A failure half way | half an admin step stays; the new resolver stays; the old item not put back, not loaded, its record not; what stays or is left not named; a refused item is waited for; Ctrl-C not seen, a second password; no helper on demand; the icon ends the command; `uninstall` says all is well |
| CLI-1's rules | the helper on another port; a silent one without an item; one look only at an unloaded one; the port looked at too late; the recorded port not used |
| Y2, D11 | the good entries of a batch are written; half a write stays; another's answer is cut off; the unended line; a symlink; any `--agent`; any `--review`; cannot look is unknown |
| K1 | a session taken over; a closed one; unreadable is missing; reads on; no overlap; the whole transcript |

## Proof

One Linux machine, four processors, Node 24.24.0, Chromium, tests as root. Final code: `df2ad556`; only this record and the test index's date came after it.

| Check | Result |
| --- | --- |
| Lint and unit tests before any change (`029793ab`), run beside each other | lint passed; 7,126 tests: 7,088 passed, 2 failed, 36 skipped |
| `npm run gate:unit` on the final code | lint passed; 7,160 tests: 7,122 passed, 2 failed, 36 skipped; no helper left running |
| `helper_contract_layer`, `agent_replies`, `rebuild_not_the_agents_job`, `free_writing_seams`, Chromium, on a fresh build | 58 passed, 0 failed |
| Processes with `lahe.js` and `serve`, before and after | 0 and 0 |

The two failures are the same before and after, and are the ones root has: `heal.test.ts` "cannot be read once stable" and `sites_styles.test.js` "an error while answering a style". `npm run build:layer` gave the committed bytes. A first browser run was cut off by a time limit of mine and is not counted.

## Old against new

`029793ab` against `df2ad556`, in one process each, on copies of the same made-up folder.

| What | Pairs | The same | D31 and what goes with it | D32 | Torn last line (4) | Not explained |
| --- | --- | --- | --- | --- | --- | --- |
| Replies, 40 in 100 of them batches; 457 were written | 3,000 | 2,953 | | | 47 | 0 |
| The hook over random transcripts and sessions, 401 blocks | 1,500 | 1,500 | | | | 0 |
| `install`, and `uninstall` after six in ten, with real helpers | 120 | 73 | 45 | 2 | | 0 |

An install's state is a mix of: macOS, Linux, Windows; a record; an item; port 80 and `.lahe` on record or in the files, Lahe's or not; a helper running; the icon; the menu's Stop; a refused password; a holder of port 80; an item that is refused or starts nothing; no systemd; one account or three. Compared: exit code, both outputs, every command that was run, `install.json`, every file in the home and of root, the lines about stops in `helper.log`, who answers on the port.

I read the 45: `port_80`, `.lahe` and their fields go from off to on, root's files of an earlier run stay, and the words name them. No exit code differs.

**Shown to fail:** one space more in the hook's reason, 59 of 500; a reply without its only file, 2 of 600; the Stop marker kept and one space less in `install`'s report, 11 of 24. One change that turned the forward's check around was *not* caught here, for the script takes such states for D31. The unit tests hold it.

**The script was wrong at first** in three ways: it waited on the real standard input, it started a helper by hand where a login item had the port, and it took the random name of the icon's build folder for a difference.

## Counted file calls

| Command | 500 reviews | 5,000 reviews |
| --- | --- | --- |
| `reply` | the same | the same: no listing, one write |
| `hook stop`, the session's open review first | 4 reads, 1 listing | 4 reads, 1 listing |
| `hook stop`, its open review last | 504 | 5,004: each `meta.json` once, as before |

Without the command's own modules. Section B6 has no row for `install`.

## Old test cases accounted for

| Old file | Cases | Now |
| --- | --- | --- |
| `install_command` | 275 moved, 149 edited (D32); 886 unchanged | `cli/install/accounts` |
| `batch_reply_own_answers`, `reply_proofread` | 439, 155 moved | `cli/reply/reply-args` |
| `hook_stop` | 293, 309 moved; 337, 356 moved | `cli/hook/transcript`; `cli/hook/stop-decision` |
| `menubar_cli` | 80 edited (D32) | |
| `server_on_another_port` | one new case, `serve` | |

New: 40 cases under `test/unit/cli/`, seven of them the moved ones.

## Line counts

| Folder | Lines | Largest | Old file | Lines, from |
| --- | --- | --- | --- | --- |
| `install/` | 1,133 | 284 | `install.js` | 20, 816 |
| `reply/` | 661 | 214 | `reply.js` | 9, 666 |
| `hook/` | 265 | 142 | `hook.js` | 9, 379 |

## What only a Mac can prove

On a Mac whose reviews are closed. `lahe status` after each step.

1. `lahe install` over the item that is loaded. The helper is a new one, and there is one plist.
2. `lahe install --port-80`, and type a wrong password three times. It is said, the rest is installed, addresses keep their port. Then the right one.
3. `lahe install --lahe-names`, and press Ctrl-C at the password. "Stopped half way", then the item is back. `launchctl print gui/$(id -u)/lahe-helper` finds it, and port 80 still works.
4. A failed install: hold port 1483 with another program while the helper is down (`nc -l 127.0.0.1 1483`), run `lahe install`, wait two minutes. It names the port-80 forward. Free the port, run `lahe install`: no password, and addresses print without a port.
5. `lahe install --menu-bar`, then a plain `lahe install`: the icon stays, and a hidden one stays hidden.
6. `lahe uninstall`. `/etc/pf.anchors/lahe`, `/etc/resolver/lahe` and `/Library/LaunchDaemons/lahe-port80.plist` are gone.
7. `node scripts/spike_login_item.js --commands`, on a CI runner.

## Not run

- `npm run gate` as one command, `check:menubar`, the rest of the browser suite, Firefox, WebKit.
- launchd, `sudo`, `pf`, a real `systemd` and Windows: stand-ins answered.
- The hook inside Claude Code, and a real transcript.

## Follow-ups

- Findings 1, 2 and 5.
- The bulletin's `LAHE-install-rollback-loses-port80` and `LAHE-install-bang-has-no-terminal` can close.

## To delete at cleanup

- Nothing in the repository. `.tsbuild/` and `test-results/` in the checkout are ignored by git.
- On the build machine, which is thrown away: `/etc/resolver/`, the clones `lahe-base` and `lahe-mut0` to `lahe-mut2`, the comparison scripts in the scratch folder, temp folders named `cmp5-*`, `oh-*` and `lahe-*`, and a stray log named `x1`.

## After the review

Read line by line against the old commands and joined with main and CLI-4. A security review ran its own programs against both sides.

**Mended,** each case seen failing first:

- **`lahe uninstall` said that it was done while files that root wrote were still there** (the password was refused). It names them now and fails.
- **Ctrl-C started what was not running.** It loaded whatever file was in the login item's place: one that had never been loaded, or Lahe itself after a Stop from the menu bar, and the Stop was gone. Now the file comes back as it was, and it starts only when it ran before. The Stop is put back.
- **Ctrl-C could be lost.** When the new helper already answered, install said "Putting back what was there before" and then finished. The person's Ctrl-C is asked about first now.
- **`lahe uninstall` for one state folder took out the login item, port 80 and `.lahe` of another.** Older than this slice. It leaves them alone and names the folder.
- **The scripts that run as root found `grep` and `rm` through the person's PATH.** Older. Their first line sets it.
- **An odd port in `install.json` ended `lahe uninstall` with a stack trace.** The usual port is taken then.
- Two test faults: the rig used the real pages port, which Lahe itself holds on a Mac where it is installed; and cases that stand in for one shared function ran at the same time.

**The reviewer's rule for Ctrl-C was stricter:** load the old item only when its text is exactly what Lahe writes. An item of an earlier version has another text, and it would then stay off after a Ctrl-C. So the question is whether it was running.

**Written down and not mended:** cutting back a torn reply can lose another agent's answer that lands in the same microseconds. `sudo` itself is still found through PATH; whoever can change that can also change the person's shell.

**A question for the owner:** `lahe install` for a second state folder replaces the first one's login item without a word.

**Held out:** `df2ad556`, the owner's words, by "Keep today's words about a terminal window until the owner has answered".
