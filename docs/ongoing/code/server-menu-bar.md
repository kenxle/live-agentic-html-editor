---
read-when: Changing a file in src/server/menu-bar/, when the menu bar's count is wrong or slow, or when the icon does not build, load or come back.
not-for: How the app looks and behaves, and what the helper tells it; see ../MENU_BAR.md.
---

# `src/server/menu-bar/`: what the icon shows, installing it and keeping it current

The app is Swift, in `macos/menubar/`, and macOS only. The summary's modules are plain Node and run everywhere. The rest of this folder turns that source into `<state>/menubar/Lahe.app`, writes its login item and rebuilds it when the source changes. Every system call goes through a runner, so the tests play the Mac.

Source files carry no comments except their `read-when` header. The why, the traps and the history live here. The old path `src/service/menubar.js` forwards to the three install modules, and `src/service/summary.js` to `summary.ts`.

## `build.ts`: one recipe

Install, rebuild and `scripts/check_menubar.js` all build through it. It compiles a fixed list of files from the clone `install.json` names, never a worktree's, from a copy it has just hashed. The build folder is inside the state folder so the last rename stays on one disk. The recipe is part of the stamp, so changing a flag rebuilds the app as changing the source does. A change to how the stamp is computed makes every installed Mac rebuild once for nothing.

**Did not finish is not failed.** A compiler ended by its limit, or a command that could not start, says nothing about the source. It gets its own code and message. Marking the source as bad would leave the icon old until the next change to it.

A build folder is named for its process. A dead process's folder is cleared at the next build, and any folder over an hour old is cleared whatever its name says.

## `app.ts`: one label, many folders

The label and the plist's path are fixed, so a copy of a state folder shares them with the one that installed the icon. Before any `launchctl` call, the plist on disk must be this folder's, as `isInstalledText` judges it, so a plist an earlier Lahe wrote for this folder still counts. The icon loads with `loadItem`, like the server's own item: launchd forgets an item a while after `bootout` returns, and answers 5 or 37 until it has.

A rebuilt icon is restarted only when it was running. Hide holds until the next login or `lahe menubar show`, and a `git pull` must not undo it. When `launchctl print` does not answer, nothing is restarted and `lahe status` says macOS did not say.

## `rebuild-tick.ts`: keeping it current

It shares the server's one 15-second beat and does little on it: read `install.json` and look at two files' times. The build is a process of its own (`lahe menubar rebuild`), because a compile takes seconds and every page waits on the server. A server started in the middle of a build sees the build folder and its live owner, and waits.

A source whose failure is recorded is not tried again until it changes. A rebuild that did not succeed for any other reason rests an hour, so a full disk does not start a build every 15 seconds.

## The summary

| Module | Its one job |
| --- | --- |
| `summary.ts` | the answer: the beat, the budget, which sessions' rows are folded again |
| `kept-parts.ts` | which review is looked at when, and what is left |
| `kept-sessions.ts` | the same for agent sessions |
| `reply-watch.ts` | answers on documents nobody has open |
| `unread.ts` | one review's unread replies |
| `cutoff.ts` | `summary.json` |
| `sections.ts` | the menu's five sections |
| `menu-text.ts` | text that is safe in a menu |

**The cutoff is written once.** Without it, the day the icon is installed it would show every old question. It was also written again whenever the file could not be read, and each time every waiting reply was forgotten. A file that cannot be read just now is left alone. A full disk holds the time in memory until there is room. A folder in the file's place never heals by itself, so the poll fails.

**Too low is a false statement too.** After a restart the server knows nothing for a while, and the longer the slower the machine. `still_reading` says so. An installed app is older than the server that answers it, so a field is added and none is changed.

**The newest logs first.** A reply that waits is almost always in one of them. Ordering them is one stat for each review, in pieces of 500.

**A poll never does the whole job.** The first read after a restart once walked every review in one go, and the helper answered nothing for about thirty seconds. Every poll now has 30 ms. One piece is one folder looked at, one piece of one log, or one session, and a poll always does at least one, so the queue moves on a machine however loaded. What is left runs between other work until the queue is empty. Nothing is thrown away for having taken long.

**An idle poll still asks each review with an unanswered item for its reply files.** A tool can append a line to one, and that moves nothing else. Looking at old ones in turn would make the owner wait ten minutes for a question. Once a minute is not enough either: the app asks every five seconds.

**Why files are looked at, and not folders.** A rename into a folder changes neither its inode nor, on ext4, its size, and Linux stamps its time from a coarse clock, so two rewrites in one tick leave a folder looking untouched. A folder's time is trusted only two seconds after it moved. A reply file is compared with the log as "at least as new", because a coarse clock gives a reply written right after the log the same time.

**Why a read-only worktree copy never waits.** Its address shows the main checkout's copy with no rail, so nobody can read the reply there, and it would wait for ever. The same holds for an ended review and a file that is gone.

**A fold is kept for an hour after its log last grew.** A fold holds every comment's text. 3,000 reviews with 24 MB of logs held 26 MB of heap. The counts stay; a log that grows later is folded from the top. The folds are swept once a minute: a sweep at every count walked all of them for each review counted.

**A session is read again** while somebody watches it, since a heartbeat ages with the clock. One nobody watches is read when its folder moves, and a closed one in its turn.

**Rows folded while `catalog.json` could not be read** have no names of the reviewer's. They are folded again at the next beat, since a session whose reviews do not change would otherwise keep the page's title.
