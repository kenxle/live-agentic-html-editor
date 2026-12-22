---
read-when: Changing a file in src/server/store/, or asking where the helper keeps something and which path rules guard it.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder.
---

# `src/server/store/`: what the helper keeps on disk

This folder holds the state folder and its path rules.

Source files carry no comments except their `read-when` header. The why, the traps and the history live here.

## `state-dir.ts`: the state folder and its rules

Where the helper keeps everything, and the rules that keep it from being talked into writing somewhere else. Loopback is not a security boundary, so the folder defends itself:

- **Outside any checkout.** A state folder inside a clone means one `git add -A` publishes a whole review history, which burns a user with no attacker involved. So `stateDir()` refuses one rather than warning. `.git` is a folder in a clone and a file in a worktree; both count. An explicit `--state-dir` goes through the same refusal. `allowInsideCheckout` exists for the repo's own tooling; nothing shipped passes it.
- **Owner-only.** Folders 0700, files 0600. `ensureDir` tightens an existing folder, because a recursive `mkdir` applies the mode only to folders it creates.
- **No symlinks inside.** A symlinked `events.jsonl` pointing at `~/.ssh/authorized_keys` turns an append-only log into an append-anywhere primitive, and the append itself is the attack: nothing has to be read back. `resolveWithin` needs both halves: the containment check alone is beaten by a symlink inside pointing out; the symlink check alone is beaten by a `..` segment.
- **Ids are path components,** so review, session and server ids go through the contract's safe-id rule before they touch a path. The agent segment of `replies-<agent>.jsonl` is one too, and the reply file pattern carries the same rule.
- **Write beside, then rename.** A rename within one folder is atomic, so a crash leaves the old whole file or the new whole file, never half a `review.json`. The temp name carries the pid and time so two helpers cannot collide.

The layout, under `$LAHE_STATE_DIR`, else `$XDG_STATE_HOME/lahe`, else `~/.local/state/lahe`:

- `service.json`: the readiness file (port, pid, per-review tokens).
- `helper.log`: one line per notable thing, and one per refusal naming the check that failed.
- `windows.json`: who holds each review's window session, beside `service.json` rather than under a review, because the question every reader asks is "does any review have a live page", and a reader that has to walk every review folder to answer will skip the walk.
- `reviews/<id>/`: `events.jsonl` (append-only, one JSON event per line); `events.jsonl.compacted-ids` (event ids `scripts/compact_draft_history.js` took out of the log, which the log reader counts as already seen, so a browser re-posting one gets a duplicate answer); `events.jsonl.pre-compact.gz` (that script's copy of the log before it ran); `review.json` (the projection the agent reads); `meta.json` (the token, the registered origins, and the notes marker, which `isNotesReview` is the one on-disk reader of); `replies*.jsonl` (what agents append).
- `meta-writes.log`: the id of each review whose `meta.json` a command wrote with no helper holding it. The helper keeps every `meta.json` in memory (`src/service/review_files.js`), and a stat of this one file is how it learns of a write it did not make, instead of a stat of every review on each page load.
- `agent-sessions/<id>/`: `session.json`; `wake.log`, the wake feed a host may `tail -f`, only ever appended to, never written atomically, because an atomic replace makes a new inode and `tail -f` follows the old one into oblivion; `monitor.json`, the monitor's heartbeat; `activity.json`, when the session last ran a `lahe` command, its own file because a takeover rewrites `session.json` and a drain landing in the same instant would race it; `delivered.json`, what the monitor already printed at this handoff; `ended-delivered.log`, which ended reviews this session was already told about (ended is a state, not an event, so a monitor with no memory of it would wake on it at every relaunch, each costing a model turn); `catalog-delivered.log`, the Library requests its monitor already woke it for, keyed by handoff rev so a takeover delivers a pending request again; `static-servers/`, the retired page servers' records; `review-artifacts/`, rendered Markdown.
- `catalog-requests.jsonl` (the Library's request queue, written only by the helper and `lahe library answer`), `catalog-attach.json` (which session the Library hands requests to, written only by the CLI so it never shares a writer with `catalog.json`).
- `stop-when-quiet.json`: the last `lahe session close` left the helper up because a page was open; this asks it to stop once that reason is gone. Written by the CLI, removed by the helper.
- `state-id`: a random token written once per state folder; a helper that finds it missing or changed knows its folder was removed or replaced.
- `styles/<style-id>/`: installed document styles, written only by `lahe style add`.

`flagFor` decides whether a printed command needs `--state-dir`. Every command Lahe prints is meant to be copied and run elsewhere, and a command copied out of a review whose state lives in a custom folder used to resolve the default one: it reported no work while items sat unanswered. The flag is printed only when it changes the answer; with the environment already pointing there, it would be a long flag on every command an agent runs for nothing. It compares with the checkout refusal waived, because it is a comparison, not a use.
