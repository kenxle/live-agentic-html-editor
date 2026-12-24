---
read-when: Changing a file in src/server/sessions/, or working out why the rail says an agent is or is not watching.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder.
---

# `src/server/sessions/`: agent sessions

This folder holds the server code about agent sessions: the session records, what may be said about whether an agent is there, the small files an agent's commands write, the commands printed for an agent, the open-file probe and the wake feed.

Source files carry no comments except their `read-when` header. The why, the traps and the history live here.

## `watchers.ts`: is anything holding a file open

The helper is local, so it can ask a question a web server never could. An agent host that arms `tail -n 0 -f wake.log` is the wake channel Lahe wants (a file tail catches every line and costs no model tokens), and it leaves a trace the kernel holds: `lsof` on the wake feed names the `tail`.

**Why an open handle is strong evidence.** The file is Lahe's, created for exactly one purpose, and nothing else on the machine has a reason to hold it open. So a process holding it open is an agent watching that session.

**What it does not prove.** Something listening is not something answering: a `tail` stays armed over an agent that stopped reading. So this answer never makes a wait shorter or quieter; it only decides which of two sentences the reviewer reads while waiting.

**The cost rule.** `lsof` is a subprocess and the reply poll runs about once a second per open page, so it never runs on the poll path. Callers get the last answer, and asking is what schedules a refresh, at most one per file per TTL and never two at once. Fifteen seconds is the monitor's own loop, far inside the ten minutes at which the rail starts shouting. The probe's own limit is as long, because nothing on the poll path waits for it: a short one kills a slow `lsof` every time and never gets an answer. After "cannot tell" the next look waits a minute. `lahe session list`, which exits in milliseconds, uses `refresh` and waits, or it would print "unknown" for every session.

**Cannot tell is `null`, never `false`.** No `lsof` (Windows, a stripped container) is `null` forever after the first attempt; asking every fifteen seconds would be a subprocess per session per quarter minute for an answer that cannot come. A timed-out or failed run is `null` this once. `lsof` exit 1 with no output is its way of saying nobody has the file open, which is an answer. `--` ends the options so a path starting with a dash is still a path. "Nobody is there" on a machine that cannot be asked would be the exact fabrication this exists to prevent.

## `wake-feed.ts`: the file an agent host tails

Every host Lahe supports can wake an agent on a line added to a file, and none charges tokens while the file is quiet. `review.json` cannot be that file: it is replaced by rename, and `tail -f` follows the old one for ever without an error.

- **Append only.** Replacing or cutting the file leaves every armed tail deaf, silently.
- **It exists before there is work.** `tail -f` on a path that is not there yet is a race, and losing it is a session that never wakes.
- **Pointers, not words.** A line names the item and the command that fetches it. What the reviewer wrote reaches an agent only through `review.json`, where it is marked as data. Text here would be a second way to give an agent instructions.
- **One line per item and revision.** Typing adds nothing, and a repeated post never gets this far. Reopened work has a new revision, so it wakes the agent again. A line counts as written only after the append succeeded.
- **A half line is ended first** (`finishLastLine`), so the next line is one a host can read.
- The command names the state folder when it is not the usual one. The shell that reads the tail runs somewhere else, and without it would look in the usual folder and report no work.

One gap: if the disk fills in the middle of a post, the event can land while `append` throws, the page's retry is then a duplicate, and the route writes no wake line for it. `lahe monitor` finds the work anyway; a bare `tail -f` does not.

## `agent-sessions.ts`: who looks after a session

One computer has many sessions and one server. A review belongs to one session for life, and `store/review-changes.ts` holds that rule. Who looks after the session can change, and `handoff_rev` counts it: an older agent's monitor sees a higher number and stops.

The wake feed is made before the record, because an agent tails it as soon as it has the id, and tailing a path that is not there yet is a race that ends in a session that never wakes.

The store's clock is not the feed's. Sharing it made a wake line change a session's `created_at` in tests.

A record is changed by copying it and writing the copy, so fields an older or newer build wrote survive, in their places. An unreadable record is never repaired. `list()` leaves out a folder with no record, because `create` makes the folder first and a slow start of another session is enough to be seen half made. An unreadable record still stops the list: the server's rule for stopping itself reads that as "cannot tell" and keeps running, and a command must not say "no session is open" when it could not look.

A change is read, then written, with no lock. A rename in the server at the instant of a takeover in a command could put the old `handoff_rev` back. It has not been seen.

## `session-names.ts`

A person runs many agents, and `s_9a38…` does not say which window to look at. A name is shown as text and nothing routes on it. The characters taken out are those that make a name read as something it is not: control characters, zero-width characters, line and paragraph separators and direction overrides. A name read from a page's title is text the page chose, so it is shown but never put in a hand-off, which is the first prompt a new agent reads.

## `monitor-files.ts`

Every deliberate end of a monitor removes its heartbeat. Left behind, it looked alive to the monitor started right after it, which refused to run, and the session sat unwatched. It removes only its own, by process number. What is read back keeps only fields of the right type.

## `liveness.ts`: what may be said

Everything is read off the computer, not taken from what an agent says.

**Nothing waiting, nothing said.** An agent sitting quietly on a review with every item answered is the usual state. A word about the agent there would be an alarm on nearly every session.

**Listening only ever holds back an accusation.** It chooses between "nothing back yet" and "no agent is listening". It never makes a wait shorter or quieter: an armed tail over an agent that stopped reading is still an item nobody answered.

**Slow is not gone.** The heartbeat is written once a loop, and a loop is 15 seconds of waiting plus a status run. On a busy machine that passes 45 seconds with the monitor working. Its process is still there, so the answer is "cannot tell". A command that would take the session away from it counts it as listening, as `hook.js` already did after a sleeping laptop made it start a second monitor.

**Except across a restart of the computer.** A heartbeat written before the computer last started is nobody's. Its process number may belong to any program now, and reading it as a live monitor would refuse a takeover for as long as that program runs. The hook, the takeover question and the rail share this one rule. A number reused without a restart still reads as alive until that process ends. The cost is a dead monitor's process number given to another program, which reads this way until that program ends.

The Library's queue, its sweep of idle sessions and its presence on a session card use `monitorAlive` too, so a slow agent's card never says "not listening" and its session never moves with no question. The guard against a second monitor is stricter (`monitor-holder.ts`, below).

**An agent that was just handed work is there** (`handed-over.ts`). A monitor ends when it hands work over, so for a while there is no heartbeat and no command. The rail then said that nobody was listening, and another agent could take the session with no question. The note counts for its handoff only. The rail believes it for two minutes, which is when it calls out that nobody is there, so an agent that died is reported nearly as early. The Library and the question before a takeover believe it for ten, like a command. The rail's poll reads the note only when there is no heartbeat file: the poll runs once a second and its file calls are counted.

A killed monitor's heartbeat used to read as alive for 45 seconds, hence the look for its process.

`isListening` never asks the probe: a command cannot wait for `lsof` there yet, so an agent that only tails the feed and ran no command for ten minutes reads as not listening.

## `monitor-holder.ts`: is it still that monitor

A command asks `ps` how long the process runs. One that began after the heartbeat was written did not write it. A process that has ended and was not collected yet (a zombie) holds nothing, though the system still answers for its number. Two seconds of slack, because `ps` counts whole seconds.

`ps` that does not answer in time is a slow computer, so the session stays held: freeing it would start a second monitor by slowness alone. Only where `ps` cannot say at all, such as Windows, a heartbeat older than 45 seconds holds nothing.

`agentIsThere` puts the same question before a takeover, and before `lahe review` says whose page it is. There "cannot say" means that the agent is there: the price is one question to the person.

The rail and the Stop hook do not ask: about 11 ms is too much for the poll, and the hook would rather miss a block than make a false one.

## `command-block.ts`

The path of the wake feed is quoted when the shell needs it.

One spelling, printed by `lahe review`, `lahe library` and `lahe session`. Two spellings of the wake command is how an agent tails a path that does not exist. The commands carry `--state-dir` when needed: a copied command without it reads the usual folder and reports no work.
