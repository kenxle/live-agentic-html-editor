---
read-when: Changing a file in src/server/sessions/, or working out why the rail says an agent is or is not watching.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder.
---

# `src/server/sessions/`: agent sessions

This folder holds the server code about agent sessions. Today it holds the open-file probe and the wake feed.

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
