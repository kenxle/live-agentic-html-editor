---
read-when: Changing a file in src/server/sessions/, or working out why the rail says an agent is or is not watching.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder.
---

# `src/server/sessions/`: agent sessions

This folder holds the server code about agent sessions. Today it holds the open-file probe.

Source files carry no comments except their `read-when` header. The why, the traps and the history live here.

## `watchers.ts`: is anything holding a file open

The helper is local, so it can ask a question a web server never could. An agent host that arms `tail -n 0 -f wake.log` is the wake channel Lahe wants (a file tail catches every line and costs no model tokens), and it leaves a trace the kernel holds: `lsof` on the wake feed names the `tail`.

**Why an open handle is strong evidence.** The file is Lahe's, created for exactly one purpose, and nothing else on the machine has a reason to hold it open. So a process holding it open is an agent watching that session.

**What it does not prove.** Something listening is not something answering: a `tail` stays armed over an agent that stopped reading. So this answer never makes a wait shorter or quieter; it only decides which of two sentences the reviewer reads while waiting.

**The cost rule.** `lsof` is a subprocess and the reply poll runs about once a second per open page, so it never runs on the poll path. Callers get the last answer, and asking is what schedules a refresh, at most one per file per TTL and never two at once. Fifteen seconds is the monitor's own loop, far inside the ten minutes at which the rail starts shouting. The probe's own limit is as long, because nothing on the poll path waits for it: a short one kills a slow `lsof` every time and never gets an answer. After "cannot tell" the next look waits a minute. `lahe session list`, which exits in milliseconds, uses `refresh` and waits, or it would print "unknown" for every session.

**Cannot tell is `null`, never `false`.** No `lsof` (Windows, a stripped container) is `null` forever after the first attempt; asking every fifteen seconds would be a subprocess per session per quarter minute for an answer that cannot come. A timed-out or failed run is `null` this once. `lsof` exit 1 with no output is its way of saying nobody has the file open, which is an answer. `--` ends the options so a path starting with a dash is still a path. "Nobody is there" on a machine that cannot be asked would be the exact fabrication this exists to prevent.
