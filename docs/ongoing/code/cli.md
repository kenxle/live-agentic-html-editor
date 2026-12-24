---
read-when: Changing a file in src/cli/server/, install/, reply/ or hook/, or working out why a command started, stopped, replaced or left alone the running helper.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder. What the server does as it starts and stops; see server.md.
---

# `src/cli/`: the commands

The commands are moving to TypeScript folder by folder. `server/` is done: it holds how every command finds, starts and stops the server. `install/`, `reply/` and `hook/` are done too: their files in `commands/` are only the paths that the dispatcher loads. The other files in `commands/` are still JavaScript. Source files carry no comments except their `read-when` header. The why, the traps and the history live here.

A person and an agent read "helper" for the server. Slice W1 changes that.

`command.ts` and `clone.ts` belong one folder up. They stay in `server/` until `src/cli/` itself holds ES modules, because the old files beside them are CommonJS.

## `server/`: there, busy, or not there

A command that could not reach the server used to take it for gone. It started another, or wrote into a log that the server was writing. A busy machine is not a stopped server. Only a port that nobody listens on says that there is none.

| `findServer` says | When | A command then |
| --- | --- | --- |
| `ours` | `health` with this folder's id, or with none from an old server | goes on |
| `other-folder` | another folder's id, also while it is starting | stops |
| `starting` | it still says so after two minutes, or after twelve seconds for a command that does not need it | says so, and that it can be run again |
| `silent` | the connection was taken, or dropped, and no answer came | never starts another, never stops it, never writes beside it |
| `stranger` | two answers that are not Lahe's | says at once that the port is taken |
| `none` | nobody listens | starts one, or reads the disk |

**A stranger takes two answers,** a quarter of a second apart. One odd answer can come from something between the command and the server, or from a program that is just leaving the port.

**The server is shared.** Every open page and every agent hangs on it. A command replaces it for two reasons only, and says which.

## `ask-server.ts`

One request that fails says nothing about the server: the connection can be dropped, or the machine can be too busy. So a request is tried again, each time on a new connection, and each failed try is a line in `helper.log` with its reason. The line names the command and never its arguments: they hold paths.

**Only what may be done twice is asked here.** A try that timed out may still be carried out.

No request is without a limit. Eight commands had none, and an agent that ran one was stuck with it. A try has four seconds, and all tries together twelve. The total only decides whether another try may begin: one that has begun gets its whole time, because cutting the last one short on a busy machine drops an answer that was on its way. A caller in the background allows a command a minute, and `lahe review` can make three of these in a row.

`LIMITS` is one object that is read at each question, so a test can shorten it.

Any program may hold the port. So no redirect is followed, which would let that program choose who answers, and an answer that never ends is broken off: after 64 KB for `health`, after 64 MB for a review.

The server looks on disk for a review that it does not hold once in three seconds. So "unknown review" is asked again only after that. A command that did not just write the review takes it as the answer (`anyAnswer`).

`createPatience` is for many reads by one command. Hundreds of reviews must not each wait out a silent server. Only time without an answer counts.

## `ensure-server.ts`

There were three starts, with fifteen seconds each and three sets of words.

**A start has forty seconds, and two minutes once the server has said that it is starting.** Reading every review takes a loaded machine a minute. After that the process is left running, and the command says that it may still be starting: a command that said "did not start" was wrong a second later. The same command run again finds it. If it is run so soon that nobody has the port yet, it starts a second process on the same port, and the port decides: the one that loses sees the other and ends.

**A process that ends is known at once,** and then the port is asked why. A server that lost the port to another start of the same folder is no failure.

**Who answers after a start** must be the server that `service.json` names: the start time in both is the same. Only the owner can read that file, so a program that took the port cannot know it, and no token is written into a page for it. It is no wall against a program of the same person, which can read the file. The same holds for a server that was there already when `ensureServer` looked by itself, and for one that has replaced the old one meanwhile: a program can take the port after the command's first look. A server is given 20 seconds to agree with the file, because it writes a damaged one again within 15. A caller that hands in what it `found` has made that look itself.

**Never beside the folder's own server.** A second server on a folder refuses to start, on any port. The command looks first, so that nobody waits forty seconds for a process that refused after one. It is stricter than the server's own check in one way: when the server on the other port is silent or starting, the command starts nothing. The server itself starts then, because a refusal that is wrong would leave a login item with nothing; a command can say that it should be run again. A copy of a state folder holds the id and the `service.json` of the first one, so the file must also name this folder. The file stays after a server has ended, so its process must be there and the start time must agree. Otherwise a program that happens to be on the old port would keep the folder's server from starting.

**A server that answers is replaced** when its service contract is lower, or when it started before the newest file of the code it runs. The first is a number that somebody has to raise. The second nobody has to remember: a two-day-old server once wrote old instructions into every review while all that a person could see looked right. A higher contract is refused: this clone is the old one, and another session may need the new server.

- A page that is open keeps a server that is only older than its code. Replacing it drops the page's connection and closes the comment boxes that are open.
- With a login item an open page does not count: some page is nearly always open, and the address stays. It waits for a quiet moment.
- A login item runs the clone it was installed from. Restarting it for a newer contract runs the same old clone again, so the command names that clone and leaves the server alone.

**It replaces only the server that it judged.** The quiet moment can take ten seconds, and another command may have replaced the server meanwhile. That new one stays.

While the menu's Stop holds, the hold is read before anything is stopped. Otherwise the old server would be gone and no new one allowed.

## `stop-server.ts`

After a crash the number in `service.json` may be another program's. So a signal goes out only when all of this agrees: the server on the recorded port answers with this folder's id and with the start time in the file, the file names this folder, and the process is one that this account may signal. "Not permitted" means that it is not ours.

It waits for the process, not for the port. A busy server that drops a request is not gone, and one with a login item is started again on the same port at once. It waits for a minute, because giving up costs more than waiting: `lahe install` has taken the login item away by then. It never ends a process by force.

Each stop drops every open page, so the log says first who asked and why.

## `last-close.ts`

The last session that closes takes the server with it, unless it always runs, somebody is looking, or nobody can say: it did not answer. When it stays for one of the last two reasons, the wish to stop is left in `stop-when-quiet.json`, and the server stops itself once it is quiet. Without that wish nothing would ever stop it.

A `service.json` that cannot be read does not say whether there is a server. The wish is left then too: a running server writes the file again and finds the wish, and a new one takes it away.

`lahe review` asks the same when it fails in a session that it made itself. When the server did not answer, or may still be starting, it is not even asked: it only gets the wish.

## `port-holder.ts`

To bind the port for an instant takes it from a server that starts in that instant. So a connection is tried. With macOS's port-80 forward in place, a connection to the pages port can hang whether somebody is there or not. Only then is the port bound, because a wrong "taken" would keep `lahe review` from starting anything.

## `install/`: `lahe install` and `lahe uninstall`

Without an install nothing changes: a command starts the helper when it is needed, and the helper stops itself when it is quiet. The install is the switch. It writes the login item, records it in `install.json`, and from then on a command asks the login item for a helper.

**A person runs it, not an agent.** Both commands refuse without a terminal, for they change what starts at login. They refuse as root: a login item belongs to one user, and a state folder that root owns would lock that user out. More than one account on the computer is a warning, because a helper that always runs can be reached by all of them.

**What the admin steps set up outlives the record of it.** A failed install took `install.json` away and left the forward. The next one wrote that port 80 was off, and every address got its port back. So the files that root wrote are asked as well: the rule and the boot item, both with Lahe's mark and the rule for this pages port, and the resolver file with the mark. On Linux and Windows a person did these steps, in files that Lahe cannot know, so there the record is all there is. A failed install names the options to give again.

**A failure half way.** Install replaces things that work, so each step has an answer for its own failure:

| What fails | Then |
| --- | --- |
| Before anything is touched: the options, the port, a silent helper that nothing can end | It says why. Nothing has changed |
| The old item is out and its helper does not end, or somebody takes the port | The old login item is put back, byte for byte, and loaded |
| An admin step | It is said, and the rest is installed. When the step broke off half way, what it wrote comes out again. What an earlier install set up stays on |
| `install.json` or the login item cannot be written | What this run set up as root comes out, then the old record and item are put back |
| The person presses Ctrl-C or closes the window | The same. No second password is asked for |
| The new item does not start a helper within two minutes | The install is undone: no login item, no record, what this run set up as root is out. A helper runs on demand again where one was |
| The icon | It is said. The install stands |

With no old item there is nothing to put back, and the last-but-one row is what happens instead.

**The words after a failure are true or they are not said.** "Nothing is left installed" is only said when it is so. What an earlier install left is named, and so is every file that could not be removed.

After the two minutes the old item is not put back. The new one runs the same program from the same clone in nearly every case, so the old one would fail too, and a login item that starts a broken helper every ten seconds is worse than none.

**Why two minutes.** Undoing throws away admin steps that a person typed a password for. After fifteen seconds it says that it is still waiting.

**A helper that does not answer.** Every other command leaves it alone, because a busy one looks the same as a stuck one. A person who runs install or uninstall wants the old one gone, and with a login item there is something that can end it: launchd asks it to stop, and ends it by force after 20 seconds. So install unloads the item and waits up to a minute for the port to be free. Refusing here would leave no way out of a stuck helper. With no login item nothing here may stop it, and install refuses before it changes anything.

**One helper for each folder.** Install stops this folder's server on whichever port it runs, because the one that the login item starts would refuse beside it, every ten seconds, until the install gave up and undid itself. A failed install puts a server back on the port where one was. When somebody else holds the port, install says so before the old login item is taken out. `lahe uninstall` without `--port` looks at the port that install recorded.

**`install.json` is not trusted with a name.** The label in it becomes a file name that uninstall removes. One that Lahe does not write is passed over, and the usual label is used.

**The icon** is asked about once. A later plain install keeps an icon that is there without touching it, so a hidden one stays hidden. An existing install plus `--menu-bar` adds only the icon and leaves the helper alone, unless the menu's Stop holds: then the whole install runs, because running it is one of the two ways to start a stopped Lahe.

The runner is a seam that every test must fill. Without it a test runs the real `sudo`, which happened once while this was built. The rig in `test/unit/cli/install/rig.ts` does not let a test leave it out.

## `reply/`: `lahe reply`

**Why the command exists.** On 2026-09-10 an agent appended an answer with a shell echo. The text had paragraphs, so one object was split over three physical lines, and the helper rejected all three. Nothing was careless about that: the tool had asked a shell to encode JSON.

It does not decide whether the answer is right, nor whether its revision is the current one. The fold decides that. When the log on disk disagrees, the command warns, and it writes the line anyway. A proofreading question is the exception: its fixes name words of one revision, so another one is refused.

**It never asks the server,** so a silent one cannot make it fail, and nothing that comes after the write can either. That matters because an agent that reads "could not append" runs the command again.

**Whole or nothing also when the disk is full.** A batch is checked before a byte is written, and then goes out in one write. That write can still end half way. It used to leave the answers that had fitted, and the second run wrote them again, the first of them glued to the torn line. So the file is cut back to where it was. It is not cut when somebody else has written after it, for that would take away another agent's answer; then the command says that part of it is there.

A last line without its end, from an agent that wrote by hand, is ended first. Otherwise both answers are lost.

A pipe with neither `--text` nor `--reason` is read as the text, because that is the shape an agent reaches for. A terminal is never read: it would hang a person who typed the command.

## `hook/`: the Stop hook

Claude Code runs it each time an agent tries to end its turn, and it may refuse. This one refuses when a session that the agent started is open and nothing watches it. It hands the agent the exact command. Every earlier fix had relied on the agent's memory.

**Which sessions are the agent's** is read from its transcript, as data. Counted are a `lahe monitor --session` command, whether the agent ran it or lahe printed it, the line of `lahe library` that says a session was started for this agent, and the output of a takeover. An id that turns up in passing is not counted: an agent that reads about another agent's session does not own it. **These patterns read printed words,** so a changed space in those commands' output breaks the hook.

**At most 32 MB are read, from the end.** A long transcript has tens of megabytes. Ids are printed again at each relaunch, so the recent end is where they are. Pieces overlap by 4 KB, so that a match across two pieces is seen.

**Any doubt lets the turn end.** A block for nothing is worse than a missed one: it starts a second monitor beside a good one. A file that is not there says something: no monitor, no review. A file that cannot be read says nothing, and then the hook is silent. It uses the server's own rule for a live monitor and does not ask `ps`. It blocks once in a turn, and every fault of its own is silence and exit 0, because Claude Code shows a hook's failures to the person.

It stops at the session's first open review. A session whose reviews have all ended costs one read of every `meta.json`.
