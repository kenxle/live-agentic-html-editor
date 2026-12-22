---
read-when: Changing a file in src/server/menu-bar/, or when the menu bar icon does not build, load or come back.
not-for: How the app looks and behaves, and what the helper tells it; see ../MENU_BAR.md.
---

# `src/server/menu-bar/`: installing the icon and keeping it current

macOS only. The app is Swift, in `macos/menubar/`. This folder turns that source into `<state>/menubar/Lahe.app`, writes its login item and rebuilds it when the source changes. Every system call goes through a runner, so the tests play the Mac.

Source files carry no comments except their `read-when` header. The why, the traps and the history live here. The old path, `src/service/menubar.js`, forwards to all three modules.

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
