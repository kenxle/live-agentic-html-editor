---
read-when: Changing a file in src/cli/, or working out why a command started, stopped, replaced or left alone the running helper, or why it wrote a review itself.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder. What the server does as it starts and stops; see server.md.
---

# `src/cli/`: the commands

`src/cli/` is one project of ES modules. `main.ts` routes a command, `commands/<name>.ts` parses, calls and prints, and each folder beside them does one command's work. Source files carry no comments except their `read-when` header. The why, the traps and the history live here.

A person and an agent read "helper" for the server. Slice W1 changes that.

`command.ts` and `clone.ts` are in `server/`, where every folder already imports them from.

## `main.ts`: one command, its own files

`COMMANDS` loads a command's module with `import()` when it runs, and a command loads what only one of its actions needs in the same way. The Stop hook runs at the end of every agent turn, so what it loads is time a person waits. `test/unit/cli/entry/loads.test.ts` counts the files of `lahe --help`, `lahe hook stop` and one drain.

`bin/lahe.js` stays CommonJS that a very old Node can read, and reaches `main.ts` with `require`. That works while no module below it has a top-level `await`, which lint bans.

A command sets an exit code and returns. It must leave nothing open that keeps the process alive, and it never ends the process itself, so output still being written is not cut.

## The old paths

`index.js`, `ask_helper.js`, `codex_monitor.js` and `commands/<name>.js` only hand on, for the tests written for the CommonJS commands, until F1. Some add names those tests read. An ES module's exports cannot be written to, so a test that replaced a function hands its own in instead.

## `serve/`

`lahe serve` on a port that is taken prints what the other program says of itself, escaped (`visible`): a terminal obeys what is in between the words. The menu's Stop is read before anything is stopped, so `--restart` does not stop a server that it then may not start.

The server's own code is loaded only when this process is going to serve.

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

**Who answers after a start** must be the server that `service.json` names (`isOnRecord`). Three things have to agree: the start time, the port, and that the recorded process is there. The start time alone proves little, because `health` tells it to everybody who asks. A program that asked once can repeat it after the server has ended, when the file is still there: then the process is missing. Or it can pass on the answer of a server that runs on another port: then the port is wrong. It is no wall against a program of the same person, which can read the file. The same holds for a server that was there already when `ensureServer` looked by itself, and for one that has replaced the old one meanwhile: a program can take the port after the command's first look. A server is given 20 seconds to agree with the file, because it writes a damaged one again within 15. A caller that hands in what it `found` has made that look itself.

**Never beside the folder's own server.** A second server on a folder refuses to start, on any port. The command looks first, so that nobody waits forty seconds for a process that refused after one. It is stricter than the server's own check in one way: when the server on the other port is silent or starting, the command starts nothing. The server itself starts then, because a refusal that is wrong would leave a login item with nothing; a command can say that it should be run again. A copy of a state folder holds the id and the `service.json` of the first one, so the file must also name this folder. The file stays after a server has ended, so `isOnRecord` is asked here too. Otherwise a program that happens to be on the old port would keep the folder's server from starting.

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

## `ask-ours.ts`: who gets a token

A review's token and the CLI secret are sent as they are, so whoever answers on the port has them. A program that waits on the port while the server is down could have any folder of the person served. So before each try the server on the port is asked who it is, and it must be the one that `service.json` names (`isOnRecord`, above). Before each try, and not once for each request: the tries of one request take up to twelve seconds, and a program can take the port in between.

A server that is slow to say it is waited for: 20 seconds, because it writes a damaged `service.json` again within 15, and two minutes while it says that it is starting. When it still has not said so, the command does not know that it is a stranger. It stops with "run the same command again" and ends nothing.

This is no wall against a program of the same person, which can read the file. Signing the two routes that take the secret would be the real answer.

**What another program says is escaped** (`visible` in `helper-log.ts`) before a command prints it: the reason of a refusal, and the address of a page. A terminal obeys what is in between the words.

## `reviews/review-index.ts`

Who holds a file, whose review it is and which session a file belongs to are three questions about the same files. `lahe review` read every `meta.json` for each of them. Now one index reads them once for a command. Asked for one review only, it reads that one only.

`again()` reads what is new: the folders that were not there before, and those that another command wrote. It reads no file twice that did not change.

## `add/`: who writes the log

Two writers of one log give the same number to two events. The server is the writer of every review that exists. A command writes only a review that it has just made, or when there is no server. It used to look in the list of `service.json` and wrote a review that was not in it by itself. A server that had learned the review a moment before wrote too.

**The server is asked even when nothing changes,** for a page that gets a script line. Its answer is what shows that it takes the review. `lahe review` does not ask then: the request for the address shows the same.

**The line goes into a page last.** A page that was loaded the moment after must find a server that takes it. A start can take forty seconds, and a build or a person may write the page meanwhile. So the page is read again just before the line goes in, and the line goes into what is there now. When the page has got another script line since, it is left alone: somebody put it there on purpose.

**The line has two halves.** The address is the helper's own: one absolute address resolves from any folder and any origin, and a relative one breaks the first time the page is served from another folder. The second half is a copy of the built layer beside the page, for the times when the helper is down. Without it that page has no rail, no word that the helper cannot be reached, and nowhere to keep what is typed. It is copied again on every run, so it stays close to the built one.

**`--remove` takes the copy out too,** when it is byte for byte the built layer. The line names it by a relative path, so a page and its copy that go to a public site together show the rail to every visitor. Any other file of that name is somebody's own.

An app is never edited. `lahe add` cannot know how the app tells a development build from a public one.

**`pick-review.ts`:** `--review`, then the line in the page, then the path. The path is what is left when a build has written the page anew without its line. A line whose review is gone or retired is dead: the page gets a new review, and the path is not asked. Another session's review is refused, and is never found by path.

For a new review the choice is made twice: once before the server is asked, because a refusal should not wait for it, and once more just before the review is written. Two runs for one page make one review.

**The copy of the layer beside the page** is made under another name and then takes its place. A folder from somebody else can hold a link with the name `lahe-layer.js`, and a plain copy would write into the file it leads to.

## `review/`

`open-review.ts` is the order, and each step before the review is made can stop without leaving anything but a closed session. A session that the command made is closed again when it fails.

**One review for a file.** The file's review is looked for at the start, and again just before one is made: rendering a page takes seconds on a busy machine, and another agent can open the same file in that time.

A file whose page already belongs to a notes review stays a notes page, whichever command opens it. `lahe review notes.md` with a site of its folder would serve everything that lies beside the notes.

**`notes-path.ts`.** Notes are often written in a home folder. Following a symlink there would serve or make a file that nobody named. A second hard link is another file's name. The file is made only when it is not there, in one step with that check, so a file that appears in between is never written over. It is looked at again then, by the same rules.

## `library/`

`openLibrary` takes the start of the server as its last argument. The command hands it `ensureServer`, and a test hands it its own.

`lahe library` without `--session` makes a new session every time. It cannot tell one agent from another, and an agent that got another one's session would have its monitor refused. It prints the address and opens no browser.

**`serve-request.ts`** reads the document's path itself and hands it to `lahe review` as one argument, without a shell: the path is what a page recorded. A review from before sessions is served only when the recorded file is there, is the person's own, and holds that review's script line. A page can record any path with its own token; it cannot write its line into that file.

## `status/drain.ts`

The drain is what an agent acts on, so it must not be quiet about what it could not read. A drain over a review that would not open printed nothing and exited 0, and the agent took that for "nothing waits". Now the review is named, and the exit code says so. A `meta.json` that cannot be read counts too: without it nobody can tell whose the review is, and leaving it out would be the same silence.

Reading marks nothing: work is listed until an answer lands, so a missed wake costs nothing. An ended review is the one thing that never stops being true, so it is written down who was told.

The marks come after the output. A drain that never reached its reader has told nobody.

**The ledger of ended reviews** is one for each session, shared by the monitor (`woke`) and the drain (`drained`), each mark with the handoff's number. A takeover keeps the session id, so without the number the old agent's marks would hide an ending from the new one. While work is left in an ended review every drain says that it ended: an agent can be compacted or cut off in the middle of a batch. So `drained` is written only by a drain that shows the ending with nothing open in it.

`drain()` answers data and a `commit()`. The command prints and commits. The monitor calls `drain()` itself, with `reader: "monitor"`, so the two cannot disagree about what waits. It marks no activity: a monitor that looks is not an agent at work.

## `watch/`: one monitor

Two monitors give one comment to an agent twice. `monitor.json` says who watches, and a process number alone does not prove it: the system gives numbers out again. A program that has the number now began after the heartbeat was written (`monitor-holder.ts`, in [server-sessions.md](server-sessions.md)).

**The heartbeat has a timer of its own.** It was written once a loop. A slow look, or `--interval 60`, let it go stale, and a second monitor started beside the first.

**Two that start at once.** Each reads the file before each heartbeat, and never writes over another live monitor. The one that finds another ends. At most one of the two does: the one that ends never writes again, so the other cannot find it. Before work is handed over the file is read once more. What is left is a stall between that read and the line, in one of two monitors that both started within the same few file calls. A lock would close it, and would keep a session unwatched when its holder dies.

**It ends for four reasons,** and each has a number the host acts on. A file that could not be read is none of them, nor is a server that is silent, busy or gone. It says such a thing once for each start, and looks again. Nothing is handed over for a session whose record cannot be read, because nobody can say whose the session is. At the start it waits for such a record too.

**The line first, then the marks.** The line is written with a call that fails when it was not written (`writeNow`); `process.stdout.write` says so only later, and the work was then marked as told. A full disk is tried again. A reader that is gone (`EPIPE`) ends the monitor as an error, with nothing marked: nobody is there to be told.

**When a monitor ends with work,** for a while nobody watches and no command has run. The agent is there: it was just woken. That is a fact of its own, with a file of its own, `handed-over.json`. It is not "at work": a rail that said so would hold back the alarm about an agent that died.

**`told-items.ts`.** What an agent was told at this handoff is in `delivered.json`, and it is only what waits now. Two things would wake an agent twice for one revision, and are handled: a list that cannot be read just now (that look tells nothing), and an item whose review could not be read when the list was written again (its key is kept). An item that was answered and comes back at the same revision wakes the agent again, as it always did.

**`watched-reviews.ts`** remembers who owns each review between looks, so a quiet look opens the `meta.json` of its own session only. `cost.test.ts` counts it at 500 and 5,000 reviews.

## `watch/codex-*`: Codex

A model turn that waits for a monitor keeps Codex from restarting. So a process waits outside the turn and puts one message into Codex's own queue. It is detached and outlives the command. It ends when it has handed work over, when its last session closes or changes hands, and when `codex-monitors/<conversation>.json` names another process.

**"Cannot tell" is an answer of its own.** When Codex was cut off while it took the message, nobody knows whether it has it. Asking again at once is how an agent got the same wake ten times. Nothing is marked, the log says so, and Codex is asked again after 5 minutes. A refusal is asked about after 15 seconds, 30, and so on up to 5 minutes. Codex has 60 seconds. One that ignores the signal to stop is not waited for.

**The lock** serializes starting, adding a session and handing over. The watcher keeps it from the moment it asks Codex until it has ended; otherwise a session could be added to a watcher that is about to leave. So a command waits for it longer than Codex may take (80 seconds). It is a hard link to a finished file, because every system has those, and a process that dies leaves no empty lock. It is taken over only when its process has ended or its number is another program's, never for its age.

**A watcher that is slow to start is left running.** The command says that it timed out. The next one finds the watcher, or starts one, and then the heartbeat decides.

The process runs from `watch/codex-worker.ts`, which starts when Node runs that file. `codex_monitor.js` does the same for a command that was started before the move. The check for processes that a test left behind looks for both paths.

## `status/read-reviews.ts`

With a server, 8 reviews are asked about at a time, each lane with its own allowance of time, so one slow answer does not use up the time of the others. With none, the log is folded, not `review.json` read: `review.json` holds no drafts, and `status` counts them.

The server proves itself before it gets a token: `isOnRecord`, once for a command, and again after a request that failed. `service.json` stays after a crash, and its process number can belong to another program by then. That program's empty answer would hide work, so an unproved server is not believed either: the review is read from the disk. An answer is taken up to 64 MB and no redirect is followed.

`status` takes the server's port and each review's token from `service.json` (`service-list.ts`). The list leaves that file in CLI-6, and this is the one place that reads it.

## `session/`

**Two takeovers at the same moment.** Both read the same number and both wrote the next one, so both agents were told that the session is theirs, and `--handoff-rev` could not tell them apart. Each number is now claimed by a line in `handoffs.log` in the session's folder, and the first line with a number has it. The later takeover wins, and the first one's monitor ends as after any takeover. A number is given once, also when a takeover has to be written again. When the line cannot be written the takeover goes on without it: a full disk must not keep a person from handing work over.

`list` reads `review.json` when the log is no newer. It folded every log of every review, which was 43,000 reads at 5,000 reviews.

**A takeover holds.** A rename in another process could read the old record, then write it back over a takeover, and the old monitor went on. `setName` reads the record again just before its file goes into place, and `takeover` looks once more before it prints.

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

**What is put back starts only when it ran before.** Install asks launchd first whether the item is loaded. An item that was not loaded gets its file back and no start: a file in that place may be somebody else's, and a person who had stopped Lahe from the menu bar did not ask for it to run. The menu's Stop (`stopped.json`) is put back as well, because a login item's server ends it by starting. Linux and Windows are not asked; there the old item is started, as before.

Ctrl-C is looked at before the server's answer. The other way round, an install could say "Putting back what was there before" and then finish.

**The words after a failure are true or they are not said.** "Nothing is left installed" is only said when it is so. What an earlier install left is named, and so is every file that could not be removed.

After the two minutes the old item is not put back. The new one runs the same program from the same clone in nearly every case, so the old one would fail too, and a login item that starts a broken helper every ten seconds is worse than none.

**Why two minutes.** Undoing throws away admin steps that a person typed a password for. After fifteen seconds it says that it is still waiting.

**A helper that does not answer.** Every other command leaves it alone, because a busy one looks the same as a stuck one. A person who runs install or uninstall wants the old one gone, and with a login item there is something that can end it: launchd asks it to stop, and ends it by force after 20 seconds. So install unloads the item and waits up to a minute for the port to be free. Refusing here would leave no way out of a stuck helper. With no login item nothing here may stop it, and install refuses before it changes anything.

**One helper for each folder.** Install stops this folder's server on whichever port it runs, because the one that the login item starts would refuse beside it, every ten seconds, until the install gave up and undid itself. A failed install puts a server back on the port where one was. When somebody else holds the port, install says so before the old login item is taken out. `lahe uninstall` without `--port` looks at the port that install recorded.

**`install.json` is not trusted with a name.** The label in it becomes a file name that uninstall removes. One that Lahe does not write is passed over, and the usual label is used.

**One login item for each account, and it belongs to one state folder.** Every folder's item has the same label and so the same file. `uninstall` reads which folder the item's text names (`stateDirIn`). When that is another one, it leaves the item, port 80 and `.lahe` alone and removes only what its own folder says of an install. An item that names no folder, such as a file that was cut off, is removed as before: nothing else would take it away. `install` still replaces another folder's item without a word. On Windows the item's file is in the state folder, and the task itself is not asked.

**The scripts that root runs name where their programs are.** macOS hands the person's own PATH to `sudo`, and a package manager's folder often comes first in it, writable without a password.

**The icon** is asked about once. A later plain install keeps an icon that is there without touching it, so a hidden one stays hidden. An existing install plus `--menu-bar` adds only the icon and leaves the helper alone, unless the menu's Stop holds: then the whole install runs, because running it is one of the two ways to start a stopped Lahe.

The runner is a seam that every test must fill. Without it a test runs the real `sudo`, which happened once while this was built. The rig in `test/unit/cli/install/rig.ts` does not let a test leave it out.

## `reply/`: `lahe reply`

**Why the command exists.** On 2026-09-10 an agent appended an answer with a shell echo. The text had paragraphs, so one object was split over three physical lines, and the helper rejected all three. Nothing was careless about that: the tool had asked a shell to encode JSON.

It does not decide whether the answer is right, nor whether its revision is the current one. The fold decides that. When the log on disk disagrees, the command warns, and it writes the line anyway. A proofreading question is the exception: its fixes name words of one revision, so another one is refused.

**It never asks the server,** so a silent one cannot make it fail, and nothing that comes after the write can either. That matters because an agent that reads "could not append" runs the command again.

**Whole or nothing also when the disk is full.** A batch is checked before a byte is written, and then goes out in one write. That write can still end half way. It used to leave the answers that had fitted, and the second run wrote them again, the first of them glued to the torn line. So the file is cut back to where it was. It is not cut when somebody else has written after it, for that would take away another agent's answer; then the command says that part of it is there. Between that look and the cut there are microseconds in which another agent's answer could still be lost. A lock would end that, and it would also keep every agent from answering when one dies with it.

A last line without its end, from an agent that wrote by hand, is ended first. Otherwise both answers are lost.

A pipe with neither `--text` nor `--reason` is read as the text, because that is the shape an agent reaches for. A terminal is never read: it would hang a person who typed the command.

## `hook/`: the Stop hook

Claude Code runs it each time an agent tries to end its turn, and it may refuse. This one refuses when a session that the agent started is open and nothing watches it. It hands the agent the exact command. Every earlier fix had relied on the agent's memory.

**Which sessions are the agent's** is read from its transcript, as data. Counted are a `lahe monitor --session` command, whether the agent ran it or lahe printed it, the line of `lahe library` that says a session was started for this agent, and the output of a takeover. An id that turns up in passing is not counted: an agent that reads about another agent's session does not own it. **These patterns read printed words,** so a changed space in those commands' output breaks the hook.

**At most 32 MB are read, from the end.** A long transcript has tens of megabytes. Ids are printed again at each relaunch, so the recent end is where they are. Pieces overlap by 4 KB, so that a match across two pieces is seen.

**Any doubt lets the turn end.** A block for nothing is worse than a missed one: it starts a second monitor beside a good one. A file that is not there says something: no monitor, no review. A file that cannot be read says nothing, and then the hook is silent. It uses the server's own rule for a live monitor and does not ask `ps`. It blocks once in a turn, and every fault of its own is silence and exit 0, because Claude Code shows a hook's failures to the person.

It stops at the session's first open review. A session whose reviews have all ended costs one read of every `meta.json`.
