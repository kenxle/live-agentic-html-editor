---
read-when: Changing a file in src/browser/review-layer/rail/, or working out why one of them does what it does.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder.
---

# `src/browser/review-layer/rail/`: the panel beside the page

Source files carry no comments except their `read-when` header. The why, the traps and the history live here.

## `conflict-toast.ts`: telling the reviewer about a clash

**Why it exists.** A reviewer asked their agent to add a module to an article and kept writing in the same spot while it worked. When they committed, the page reloaded onto the agent's version, replay's fourth branch ("matches none of these") flagged a conflict and wrote nothing, and their paragraphs vanished from the page. They were safe on the conflict card, but nothing said so, and the writing looked lost. The toast says there was a conflict and it only needs resolving.

The toast itself is the rail's, and the collision is replay's. This module is only the decision between them: when a collision is news, what the toast says, and where pressing it goes. `index` calls `sync()` after every replay pass, after a resolution, and when the reviewer stops presenting or leaves a read-only window.

The rules:

- **Until dealt with.** A conflict is a record id plus the revision that conflicted. Each has two states, raised and dealt with, kept in session storage (the same place the rail keeps its overdue notices, so they last as long as the browser tab). Dealt with means the reviewer pressed or swiped the toast, or resolved the conflict. A repaint that finds a standing conflict raises nothing. A reload raises again every open conflict not yet dealt with: the agent may still be writing, so a reload with the toast up is likely, and it must not take the toast away for good while the conflict stays. A conflict that closes, however it closes, is forgotten, so the same record clashing again later is told again.
- **One toast.** Several collisions share one toast that names the count. A new one while a toast stands replaces it with the new count.
- **It waits.** Sticky, with no timer. It goes when pressed, swiped or closed, or when every conflict it named is resolved. A toast replaced by a newer count, or taken down because its conflicts closed, was not dealt with.
- **Held while hidden.** While the review is hidden for presenting, or the window is read-only, nothing is raised and nothing is spent. The next sync after the reviewer comes back raises it.

The dedupe is this module's own. Every raise gets a new key, because the rail refuses a key it has seen for the life of the rail, and a conflict that closed and came back must be told again.

The module keeps its own copy of the state, so a storage that is missing, unreadable or full still stops repeats within the page. Each list keeps its newest 50 keys: a tab told fifty collisions and resolving none is not helped by the fifty-first.

Pressing opens the rail on the first conflict card still standing, the way a reply toast opens its card: it reveals the card first, because the Active filter may be hiding it and a jump to a hidden card is a jump to nothing, then scrolls to the conflict choice and focuses the card.

[replay_branches.md](../../diagrams/replay_branches.md) shows where branch four raises it.
