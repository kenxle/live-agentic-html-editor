---
read-when: Changing a file in src/browser/review-layer/storage/, or working out why one of them does what it does.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder.
---

# `src/browser/review-layer/storage/`: what the review layer keeps in the browser

Today this folder holds one file, `merge.ts`. The rest of browser storage arrives with a later slice of the [TypeScript migration](../../features/20261112.01_typescript_migration/parts/target_layout.md). The old path, `src/shared/merge.js`, forwards here until the migration's finishing slice.

Source files carry no comments except their `read-when` header. The why, the traps and the history live here.

## `merge.ts`: browser storage against the store, for one item

The rule, stated once because two people who each invent half of it produce a tool where an agent's stale "handled" retires a comment the reviewer just reworded: the browser wins on content for anything the server has not acknowledged; the store wins on lifecycle, per revision; except the reviewer's own close at that same revision. The per-revision half is the point. The case it protects: the reviewer marks a comment ready (rev 1); an agent replies handled naming rev 1; the server goes down; the reviewer rewords (rev 2, ready in the browser); the server returns and the page reloads. The merged item is rev 2, ready, with the new words.

A store revision ahead of the browser's wins outright: another window moved the item on, or this browser's copy is stale after a restore, and the browser has nothing newer to protect. At the same revision the lifecycle is the store's, because a reply naming that revision is what the store knows and the browser does not; but the reviewer's close is a lifecycle fact the browser knows first (its close event may still be in the outbox), and nothing at the same revision can undo a close, so it stands. Content fields are the reviewer's typing and the region it is tied to, everything only the browser can know; a choice press is content like a note. Optional content fields the browser copy lacks are absent from the result rather than present as undefined; each is deleted by name, so the compiler refuses the delete if the field ever becomes required.

Acknowledged means the server has confirmed the event carrying this revision. The store keeps that in a side table and hands the merge a predicate. The list merge keeps the browser's order, then anything only the store has, so the rail never reorders under a focused card. The reasons on the result say which half of the rule decided, so a failing test names it.
