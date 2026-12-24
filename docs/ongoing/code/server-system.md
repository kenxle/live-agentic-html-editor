---
read-when: Changing a file in src/server/system/, or working out why one of them does what it does.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder.
---

# `src/server/system/`: the helper and the computer it runs on

This folder holds what ties the helper to the machine: its login item, the service manager, the install record, the stop hold, the macOS admin steps, the quiet moment before a restart, the source-age check, self-stop, the state folder's token, the listening ports, the 15-second timer and the check for a second server.

Source files carry no comments except their `read-when` header. The why, the traps and the history live here.

## `login-item.ts`: what a login item is on each system

The login item makes the helper start at login and restart if it stops. `lahe install` writes one and `lahe uninstall` removes it. One item per system: on macOS a LaunchAgent plist (RunAtLoad, KeepAlive), loaded with `launchctl bootstrap gui/<uid>`; on Linux a `systemd --user` unit with `Restart=always`, enabled with `systemctl --user enable --now`; on Windows a Task Scheduler task imported from XML, run at logon plus a once-a-minute trigger that starts it again if it stopped (a running task ignores it) and restart on failure.

**The item pins everything.** A service manager does not start programs with the user's shell environment, so the item names the Node that ran the install, the clone's `bin/lahe.js`, the port and the resolved state folder, all as absolute paths. Nothing is read from `PATH` or `LAHE_STATE_DIR` at login.

**Every argument is quoted by its own format's rules:** a plist `<string>` per argument, systemd's double-quote rules with `%` and `$` doubled, and the Windows command-line rules (the ones `CommandLineToArgvW` and the C runtime read back: backslashes are literal unless they come before a quote) inside XML. Windows paths cannot hold a quote, so an argument with one is refused rather than trusted to the quoting. On Windows the task runs `conhost --headless`, because `node.exe` is a console program and started directly at logon it would open a window.

**The item says it is an interactive program.** Every page and every agent waits on the helper, and launchd throttles the processor and disk time of a job that does not say what kind it is. Measured on a Mac at a load average of 105, the same loop got 0.6 seconds of processor time in 12 seconds with no `ProcessType`, 1.0 with `Adaptive` and 8.4 with `Interactive`; a helper installed without it answered a trivial request in 6 to 35 seconds. launchd reads the value when it loads the item, so an existing install gets it from the next `lahe install`. On Windows, Task Scheduler's default priority of 7 is below normal in the same way, so the task asks for 5, a normal program's. That one comes from Microsoft's documentation and has not been measured. A systemd user unit has no such default.

**The plist's bytes are a contract with machines already installed.** `startThroughItem` loads an unloaded item only when the plist on disk is what `describe` writes for the record, so changing a byte of the plist text makes every existing install refuse until it is reinstalled. The menu bar app's `ownsItem` compares the same text, and an icon that fails it is taken for another state folder's: never rebuilt, shown or removed. `isInstalledText` therefore also accepts the text from before `ProcessType`, and both checks go through it. A further change adds its earlier text there.

The menu bar app's item uses the same plist with `keepAliveOnCrash`: KeepAlive restarts it only after a crash, so Hide (a clean exit) stays hidden until the next login. The helper's item restarts on any exit.

A label is a file name and a service name. Only Lahe's own two labels, and test labels starting `lahe-test` or `lahe-spike`, pass `knownLabel`, so an edited `install.json` cannot point a `lahe` command at another job.

## `service-manager.ts`: running service-manager commands

Commands are argument arrays for `spawnSync`, never a shell line. `loadItem` is the one way an item is loaded, by `lahe install` and by a start that finds the item unloaded. Each has a two-minute limit, there only to end a command that hangs, because a command killed at its limit reads as a failed load and undoes an install. `sudo` has none: it waits for a person to type a password, and a slow typist is not a failed admin step.

**Loading an item on macOS** boots out any job with the same label, waits until `launchctl print` no longer finds it, bootstraps, and tries again up to three times while bootstrap exits 5 or 37. Both waits back off, and the first is counted in asks and not seconds, so a slow machine is not given less of a chance than a fast one. An install that moved the login item from one Node to another failed with `Bootstrap failed: 5: Input/output error`, and a second attempt moments later succeeded; the cause is not proven, and the likeliest is launchd refusing a bootstrap right after the old job exits or its plist is rewritten. If error 5 comes back after this, look at the timing first (board row LAHE-install-over-loaded-item).

**Starting through an installed item.** The CLI never spawns its own helper when a login item is installed: a second copy would hold the port, and the service manager's own restart would then loop on it. It asks the item, and waits. An item launchd has no record of (unloaded by hand, or a stale install) is loaded from its fixed path first, and only when that plist is exactly what install writes for the record; the path comes from the home folder and the label, never from the record, so an edited `install.json` cannot have a file somewhere else loaded. One uid is used for every `launchctl` call, the caller's, else the record's, else this process's; using the record's in one call and the machine's in another once made a test see the wrong one. launchd will not start a job again within ten seconds of its last start, which is why the wait is forty seconds: on a loaded computer the helper is often still coming at twenty, so the refusal says to run the same command again before it mentions `lahe uninstall`. A health probe that never answers cannot hold the wait past its deadline: it gets what is left of the wait plus a second.

## `install-record.ts`: `install.json`

The CLI reads `install.json` to know it must ask the login item for a helper instead of spawning one. The record holds more than the server reads (the admin steps, the menu bar block), so it is kept and rewritten whole, and the server reads its own fields through `installedView`. The item names the Node that ran the install and the clone it ran from, so removing either means installing again, and `lahe status` says which.

## `stop-hold.ts`: the menu bar's Stop

The menu's Stop writes `<state>/stopped.json` and then unloads the helper's login item, because a plain kill would be restarted at once. The file is the hold, for every port on that state folder: `startThroughItem`, the CLI's own spawn of `lahe serve`, and the helper's own start all refuse while it stands, so an agent's `lahe` command fails in one line and starts nothing. Three things end it: the menu's Start and `lahe install`, which remove the file, and the login item starting the helper at login, the one helper start that removes it. Nothing else removes it, so a running helper always means a person started it.

A marker that cannot be read still holds: the file existing is the hold, and its time is only what the message says. Its `by` field goes into a one-line message an agent reads, so only plain words are repeated; anything else reads as "menu bar".

"Started by the login item" means launchd's own child (parent pid 1) with `XPC_SERVICE_NAME` set to the job's label; a command run from a terminal has neither. Only macOS: the marker is written by the Mac menu bar app, and elsewhere only `lahe install` ends it.

## `admin-steps.ts`: the two macOS root steps

`lahe install --port-80` and `--lahe-names` each make one `sudo` call. **Root never reads a file the user owns:** the root script builds each file's text itself from constants in the script and writes it into a root-owned folder. Its one argument is a port number, and the script refuses anything else before it writes anything. The script is a constant; nothing is spliced into it. Every file carries the marker `# lahe-managed`, and both the install and the removal scripts leave alone a file without it.

The shell printers in `ROOT_TEXT_FUNCTIONS` are generated from the same line tables as `resolverText`, `forwardRuleText` and `forwardDaemonText`, and a test runs them as the user, printing only, to check they match byte for byte. That is why no line may hold a single quote or a `%` other than the port's placeholder.

The forward is a pf rule in the `com.apple/lahe` anchor. macOS's own `/etc/pf.conf` already has `rdr-anchor "com.apple/*"`, so no system file is edited. A launchd daemon loads the anchor again at every boot. The daemon's XML comment holds no double dash, which XML forbids. On Linux the `.lahe` resolver is a systemd-resolved drop-in the person writes by hand (`docs/INSTALL.md`).

## `quiet-moment.ts`: waiting for a quiet moment

An always-on helper older than its code is replaced even with review windows open: the address and port do not change, and the layer rides out a helper restart. It waits for a moment when no review's log is being written, so a comment is not in flight while the helper goes. A comment that is still lands anyway, from the page's outbox on reconnect; the wait only makes that rare. The first look reads the log time of every review. It looks again when the newest write could have gone quiet, and then only at the fifty newest logs: thousands of looks, several times in ten seconds, kept a busy machine busy. A log outside the fifty that is written meanwhile is missed, and costs what a post that is in flight costs anyway.

## `source-stamp.ts`: a helper older than its code

The helper is deliberately shared and long-lived: one process serves every project, agent and session on the machine. That is what makes `lahe review` one command, and it is how a helper ends up running since before the clone was last edited, silently writing the old behavior. It happened: a change to the agent instructions in `review.json` did not reach agents for two days, because the helper held its modules in memory, and the per-review page servers (then spawned fresh) made everything else look right.

**Why not compare versions.** `/health` reports the package version and the service contract number, and neither changed that day: the version did not move and nobody remembered to bump the contract, which is exactly what people do not remember. The signal that cannot be forgotten is the filesystem: if a file the helper loaded at boot changed after it booted, the process runs code the clone no longer has.

**What counts as the code:** everything the helper loads at boot and holds, `src/` and `vendor/`. `dist/` is not in it: the helper re-reads the bundle when it changes, so a rebuilt layer needs no restart and must not force one mid-review. A check that cannot tell (an unreadable start time, no source on disk) says "not stale": it must never bounce a helper other sessions are using. `LAHE_SOURCE_DIR` replaces the roots so a test can age a scratch tree instead of touching the real clone's mtimes, which every other test running beside it shares.

**Cost:** one readdir per folder and one stat per file, stopping at the first file newer than the start, and it runs only when a helper is answering.

Its module sits three folders below the clone root (`src/server/system/`), not two as the old file did.

## A helper that does not answer when install runs

This part lives in `src/cli/commands/install.js` too. Every other command leaves a silent helper alone, because a busy one looks the same as a stuck one. A person who runs install or uninstall wants the old one gone, and with a login item there is something that can end it: launchd asks it to stop, and ends it by force after 20 seconds. So install unloads the item and waits up to a minute for the port to be free. Refusing here would leave no way out of a stuck helper. With no login item nothing here may stop it, and install refuses before it changes anything.

## Undoing an install

This part lives in `src/cli/commands/install.js`. Install waits two minutes for the helper the item starts, and says after fifteen seconds that it is still waiting, because undoing throws away admin steps a person typed a password for. A rollback leaves the server as the install found it: if a helper of this state folder was running, or was there and never answered, one is started on demand again.

## `process-alive.ts`: whether the owner is still there

A style lock and a menu bar build folder each name the process that left them. Only "no such process" counts as gone: a process another account owns refuses the signal and is still running.

## `self-stop.ts`: stopping when nothing needs it

The last `lahe session close` stops the server, unless a page is open or the Library was looked at in the last two minutes. Then the reason to stay lapses and nothing would stop it: every test run that closed its session with a page open left a server behind, and one Mac collected 1,892 of them and 12 GB. So that close leaves `stop-when-quiet.json`, and the server watches for the quiet itself.

The two minutes count again from a wake from sleep, which is a check that came more than four intervals late, because a page that is still open has not been heard from yet. An open session takes the ask back; its own close decides. Sessions are looked at last: there are hundreds, each a file, and an ask stands for as long as a page is open.

**A folder that is gone stops it whatever is open:** nothing it writes reaches anyone, and a test that removes its folder takes its server with it. An always-on server stops for that too; its login item starts it again. A file that cannot be read is never taken as a file that is gone, and a restored backup that still names this server keeps it.

A new server removes an ask it finds, so a hand-started `lahe serve` is never stopped by a close that happened before it existed.

## `state-id.ts`: which state folder this is

A random token, not the folder's inode: Linux readily gives a new folder the old one's number. `/health` reports it, so a command pointed at another folder can say so in place of failing on the port. A server too old to report one is not judged, and neither is a folder whose own token cannot be read.

## `stall-clock.ts`: noticing that the server itself stood still

A 5 second timer that fires 2 seconds or more late means the process could not run: a loaded machine, a stop signal, or a computer that slept. It tells the holders how late it was. A jump of the clock forward looks the same and is treated the same.

Each request looks at the clock too. After a computer sleeps the timer can come up to 5 seconds after it wakes, and a second window that asked in between was given the review of a page that never left.

## `listeners.ts`

A browser tries `::1` first for a `.localhost` name, so each port is bound there too. A machine with no `::1` is served on `127.0.0.1` alone. A `::1` port that another program holds stops the start: the browser would load that program at a Lahe address.

The four ports are bound one after the other, and a failure gives back those that were bound. An error of a port that is open, such as no file handles for a new connection, is a log line. With no listener for it, the second one would end the process.

`close` ends every connection. A page asks on connections that stay open, and a server that waited for them to end by themselves never stopped.

## `pages-port.ts`

A server asked for any free port is a test's. It takes a free pages port too, so that a test never binds the real one.

## `one-server.ts`

Two servers on one folder write the same logs, and each gives out the same numbers. The port kept them apart until somebody named another port.

It refuses only what it can prove, because a refusal that is wrong leaves a person with no server at all. The proof is: `service.json` is this folder's and names another process, that process is there, and the port in the file answers `health` with this folder's id and the start time in the file. The answer has to come twice. A server that was told to stop closes its ports before it can answer a second time, so one that is just ending is never the reason. Everything else lets the start go on: no answer within a second, a server that is still starting, a number that another program has now, a server too old to say these things. A process that this account may not signal is not this folder's server either: otherwise another account could answer on the old port with the old values, which `health` tells any local program, and keep a person from starting on any port.

So two servers can still start together on two ports, when neither has written the file yet. That is as it was. On one port the port decides.

A login item that is refused is started again by the system: launchd after ten seconds, systemd after two, Windows within a minute.

## `beat.ts`

One flag said "running" and was put back only when everything went well. One moment without file handles ended three jobs until the next restart. Each step stands by itself now, with one log line for each reason. A stopped beat begins no further step.

## `health-probe.ts`

It asks a port that any program may hold. So it follows no redirect, which would let that program choose who answers, and stops reading after 64 KB, which is far more than `health` ever says.

For a loop that waits for a start. It has a limit, because a port that takes a connection and never answers once held a wait for a day. A command that has to know whether there is a server asks in another way (`src/cli/server/find-server.ts`, in [cli.md](cli.md)), which tells "none" from "busy". No command uses `probeHealth` any more; the tests do.
