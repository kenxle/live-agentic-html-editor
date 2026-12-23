---
read-when: Changing how the server starts or stops, what lahe serve does when a start fails, or one of the files directly in src/server/.
not-for: The ports, the timers and the login item, which are in server-system.md; what happens to a request, which is in server-http.md.
---

# `src/server/`: the start and the stop

The files directly in `src/server/` put the server together. Source files carry no comments except their `read-when` header. The why, the traps and the history live here.

`src/service/index.js` hands on what `main.ts` exports, as an ordinary object, because old code and tests replace functions on it.

## `main.ts`: the order of the start

What can fail without a trace comes first: the folder, the Stop hold, the layer's file, another server on this folder. Then the folder and its id, because the first answer already says which folder it is. Then the ports, because a port that is taken must be found out before a file is touched. Then everything is read. `service.json` comes when all is there: a command that finds it uses everything it names, the CLI secret and each review's token.

| Step | What went wrong, or would, when it comes too early |
| --- | --- |
| The layer's file before the ports | A start with no layer kept both ports and said "starting" for ever, and every command waited with it |
| The ports before the reading | A server that is not on its port looks dead, so commands start another |
| The folder's id before the ports | A command would be answered by a server that cannot say whose it is |
| The reading before the door opens | "Unknown review", "not registered", a second window on one review |
| The secret and the named reviews before `service.json` | A command finds the file and is refused with what it says |
| `service.json` before the Stop marker goes | A login item's start that fails on a taken port would end the hold a person set |
| The window holders before the door opens | A second window is given a review that has one. Their thirty seconds begin when they are read, so they are read last |
| The clocks before the door opens | Nothing after the door may fail: a request that was let in would meet a server that is going away |
| The self-stop after the door opens | It takes away `stop-when-quiet.json`. A start that fails must leave the wish of the last close to the next one |

The old page servers and the menu bar's look ahead come behind the start and are not waited for. No harm would come from them being sooner, only time.

**A failure gives back what the start took,** newest first: each thing it takes says how to give it back. A failure once left the process up, answering "starting".

**The port is fixed.** A page has it in its script tag and no way to learn a new one, so a server on another port would break the promise that a page finds its way back after a restart.

**The checks of the addresses are not waited for.** One can take fifteen seconds, and until `service.json` is written a command that sees `health` finds no process in it. Each result writes the file again.

`--origin` with no `--review` is refused. It added the origin to every review the server held, and nobody asks for that with one flag.

## `main.ts`: the stop

The timers stop first. The ports close in the same turn, so nothing new comes in. Then the requests that wait at the door are carried out, and only then are the reviews let go and `windows.json` and `service.json` written, so that a beat or a comment that was at the door is in them.

**What it waits for** is the requests that were at the door when the ports closed: one a turn, a number that cannot grow. Every connection has been ended, so a body that is half sent is broken off and not waited for; the page sends it again. After that it waits for the ports and the name server to say that they are closed. The files are written before that last wait, so nothing is lost if it never ends. A second Ctrl-C or `SIGTERM` ends the process at once. A second `SIGHUP` does not: a terminal that closes sends it more than once by itself.

A signal that comes before the server is ready ends the process as the system does. Every file is written beside and renamed, or appended, so nothing is half written.

`service.json` stays after a stop. A command reads the port in it and asks.

## `loading.ts`

Fifty reviews or page-server records at a time, with a turn in between, so that `health` is answered while thousands are read.

## `ready-report.ts`

What `service.json` says of the pages, and the three lines each start writes to the log. Without `lahe install` there is nothing about it in the file.

## `server-parts.ts`

One of each: the list, Open, the sweep and the menu bar read the same queue, the same store and the same registry. `touched` tells the Library and the menu bar that the server stored something, because neither looks at every review each time.

## `direct-start.ts`

A start by a test, from its environment. The channel to the process that started it is a lease: when a test worker is cut off, the channel closes and the server stops. A real server has no such channel.
