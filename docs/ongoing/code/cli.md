---
read-when: Changing a file in src/cli/server/, or working out why a command started, stopped, replaced or left alone the running helper.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder. What the server does as it starts and stops; see server.md.
---

# `src/cli/`: the commands

The commands are moving to TypeScript folder by folder. `server/` holds how every command finds, starts and stops the server. `status/` and `session/` hold `lahe status` and `lahe session`. The files in `commands/` are still JavaScript and call them. Source files carry no comments except their `read-when` header. The why, the traps and the history live here.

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

## `lahe install` and the server

Install stops this folder's server on whichever port it runs, because the one that the login item starts would refuse beside it, every ten seconds, until the install gave up and undid itself. A failed install puts a server back on the port where one was. When somebody else holds the port, install says so before the old login item is taken out.

## `status/drain.ts`

The drain is what an agent acts on, so it must not be quiet about what it could not read. A drain over a review that would not open printed nothing and exited 0, and the agent took that for "nothing waits". Now the review is named, and the exit code says so. A `meta.json` that cannot be read counts too: without it nobody can tell whose the review is, and leaving it out would be the same silence.

Reading marks nothing: work is listed until an answer lands, so a missed wake costs nothing. An ended review is the one thing that never stops being true, so it is written down who was told.

The marks come after the output. A drain that never reached its reader has told nobody.

**The ledger of ended reviews** is one for each session, shared by the monitor (`woke`) and the drain (`drained`), each mark with the handoff's number. A takeover keeps the session id, so without the number the old agent's marks would hide an ending from the new one. While work is left in an ended review every drain says that it ended: an agent can be compacted or cut off in the middle of a batch. So `drained` is written only by a drain that shows the ending with nothing open in it.

`drain()` answers data and a `commit()`. The command prints and commits. The monitor still calls the command (`commands/status.js`) until CLI-3, with the options `markEndedDelivered`, `deferDelivery`, `reviewOwners`, `patience`, `onSilent` and `suppressActivityTouch`.

## `status/read-reviews.ts`

With a server, 8 reviews are asked about at a time, each lane with its own allowance of time, so one slow answer does not use up the time of the others. With none, the log is folded, not `review.json` read: `review.json` holds no drafts, and `status` counts them.

`status` takes the server's port and each review's token from `service.json` (`service-list.ts`). The list leaves that file in CLI-6, and this is the one place that reads it.

## `session/`

`list` reads `review.json` when the log is no newer. It folded every log of every review, which was 43,000 reads at 5,000 reviews.

**A takeover holds.** A rename in another process could read the old record, then write it back over a takeover, and the old monitor went on. `setName` reads the record again just before its file goes into place, and `takeover` looks once more before it prints.

## `status.read`

A plain `status` asked the server about every review, one request each: minutes on a loaded machine. The route answers ids and counts at once, so only reviews with something to say are asked about. It gives no token and no word of a page, and it is signed like the menu bar's requests, so the CLI secret never leaves the command.

`signed-ask.ts` uses `node:http` because Node's `fetch` sends `sec-fetch-mode`, which the server refuses as a browser's.

The server (`server/http/status-route.ts`) keeps each review's counts until its log or a reply file moves, and yields every 30 ms. The first ask after a start reads every log. A command waits 4 seconds for the answer and then reads for itself, and the server keeps what it counted for the next one.
