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

## The style switch: trying a document style with no reload

`STYLES.md` says what the button does. A page carries the house style as a link or, in rendered Markdown, a `<style>`; a kept style is one more link after it. A preview turns the document's own links off by property, so the page's markup is unchanged, and adds one link marked as Lahe's, which anchoring and replay skip. Nothing in the body changes, so an open box, an edit in progress and a highlight survive.

**One paint per restyle (`style-preview.ts`, `page-styles.ts`).** A new sheet goes in beside whatever is showing and changes nothing until it has loaded. The swap runs in the load event's own task, before the browser paints. An `await` between the two would show a frame of both styles, or of neither. So holding an arrow key through the list ends on the last style, and a pick that was overtaken settles at once instead of waiting on a link that will never fire.

**A load that fails** leaves the preview that was showing. With none, the page goes back to its own style and says the style is no longer installed. A browser says only that the sheet did not load, so a helper that is restarting at that moment reads the same way. A list request that goes unanswered is told apart, and changes nothing.

**The reader stays put (`reading-position.ts`).** What is kept is the finest block near the top of the window, a table's row and not the table, and never one pinned to the window: a sticky column head is at the top wherever the page is scrolled, so holding it holds nothing. The position is put back once the fonts are in. After a reload, sync restores the position, so `restore()` does not.

**What comes from outside is checked (`installed-styles.ts`, `kept-style.ts`).** A link in the page, the list, a stored preview and a note's words can say anything. A colour reaches an inline style and a name reaches the note to the agent only after the contract's checks, so neither can carry markup or an instruction. The house strip's six colours are the tokens in `vendor/stclair-doc-style/system-tokens.css`.

**The words (`style-panel.ts`) are data**, so every state is checked without a browser. The rail draws them and decides nothing. `null` hover text means the button's own name is better than showing a raw id for a moment.

**Waiting (`style-request.ts`)** ends with any reply, a rewording or a delete. The marker `lahe-style: <id>` is the only part of the note that is acted on.

`page-styles.ts` keeps two live collections of the page's `link` and `style` elements. The panel asks what is showing on many repaints, and a selector over a long document each time is work that grows with the page.

## `send-button.ts`, `locked-controls.ts`: Send buttons and locked fields

A rail refresh repaints every Send button, so one that is right must not be written: with seventy cards, those writes made typing lag. A locked Send button is never disabled, because a disabled button cannot say why.

Every button that sends carries `data-lahe-send`; whoever builds one paints it, and the rail repaints them all when Hold flips. With Hold on nothing reaches the agent until it is released, so the button says where the words go. The tip is drawn by `SEND_TIP_CSS` at once, with no native `title`, which would show late and say it twice.

A window that lost the review to another one used to disable its boxes. A disabled control swallows the click, so a reviewer got a dead box that said nothing. A locked one keeps its events, so its owner can answer the click with the way out, and says where the review is in its placeholder. Tab, Escape and the arrows are not typing keys: they are how a keyboard reviewer moves through the rail.

Both files register as `LAHE.highlight` with the modules in `protection/`, the name their old file had.

## The rail's words and rules

The rail is moving out of `src/layer/overlay.js` in three parts ([B6 spec](../../features/20261112.01_typescript_migration/slices/B6-spec.md)). The first moved what it says, what it decides and how it looks into modules with no page behind them. `overlay.js` and `zoom.js` read them as one object, `LAHE.railParts`, or `src/layer/rail_parts.js` in Node, until the third part.

**`rail-types.ts`.** The tabs, replay and the entry file are written against this interface. Everything a caller may do is here; what only specs ask of the rail stays out of it, because the rail's root is closed and nothing outside can look in.

**`rail-names.ts`** holds what other files compare with. The card marks are there because the stylesheet and the cards must spell them alike.

**`rail-theme.ts` and the `*-css.ts` files.** `:host { all: initial }` keeps the page's fonts and colors out: a closed root stops selectors, not inheritance. The page picks light or dark, not the system. Dark keeps the relationships and not the numbers: the card and the rail are the lit surface and the pane behind them is the ground, and the washes are the dark paper with the hue mixed in. The five rule files are joined in the order the rules cascade, so a file holds one stretch of the sheet and not one region. A fly-out is placed as fixed, because the rail clips. A chip needs `min-width: 0`, or one long path pushes it wider than the rail. The late card and the held card carry their meaning on the whole border, never a stripe on one side. There is no transition on the rail's width: a rail that eases toward the pointer feels broken while it is dragged.

**`status-words.ts`.** One line says whether the work is stored and whether the agent is on it. There were two once, and they contradicted each other in front of the reviewer. The agent half rides only on "Stored", the one state in which an agent could have had the work. An age is worked out from a time on every reading, never taken from the answer, because the helper repeats an unchanged answer for as long as nothing changes. A session's name is filled in literally, and a name read off a page's title is never put in the hand-off message: that text is a new agent's first prompt.

**`agent-answer.ts`** reads the server's answer once, from `unknown`. A state it does not know says nothing: a rail that invents a sentence for an unfamiliar string is worse than a quiet one.

**`card-wait.ts`.** An answer that the page did not bear out is still an answer, so its card is never late. A held or refused item never reached the agent, so nobody is slow. `overlay.js` asks `waitsOnAgent` before it asks whether an item is held, because that question reads the whole outbox.

**`card-words.ts`, `run-summary.ts`.** A folded line has one source per kind, and falls through to the others: a blank line is a card the reviewer cannot tell from the one above. A draft that changes nothing is not drawn, because its card showed the whole block struck through, which reads as a deletion.

**`choice-answer.ts`** uses the words of the button the reviewer pressed. It asks `getElementsByClassName`, whose list the browser keeps live, rather than searching the page with a selector for each card.

**`turn.ts`.** The one builder for every turn on every card, so the reviewer's words and the agent's look the same everywhere.

**`toast-swipe.ts`.** A flick is a shortcut past the full throw, not a way to lose a message with a twitch. Speed is read over 12 ms, because WebKit and Firefox deliver several moves in one millisecond.

## The tabs

**The tabs draw what changed.** Every event of a review ends in a refresh of a tab, and every load delivers every answer again. Drawing all cards each time cost 0.4 s for the Done tab with 400 handled records, and 2 s for a load's answers. So a card remembers the record it shows (`record-memory.ts`). The store hands out one-level copies, so comparing the top-level fields is enough: a record nobody wrote keeps its nested objects. Whoever changes a nested object in place breaks this.

**What the rail works out for itself.** A card's "held" chip is not in its record: it comes from the outbox. The comment and edit listeners of the tabs run before the event is queued, and the status line repaints only when it changes. So while Hold is on, a tab draws again any card whose chip still says ready (`held-chip.ts`).

**`message-box.ts`.** What is in the field is the truth, and the stored draft is a copy of it. The old boxes were filled from storage at each refresh, so a full storage emptied them. A card has one box: before an answer it adds to the comment, after one it continues the thread. When the answer lands under the reviewer's hands, the caret goes along. A box that disappears sends the next keys to the page, and the page may have shortcuts.

**`active-row.ts`.** The note is the field: "do we really need a button for 'reword'?" The node the reviewer reads and the node they type in are one, since swapping them on click is a row rebuilt under a caret. The words of "Add another message" join the comment and open no round, because a round is a finished exchange. Whether a note can be typed in is said again at every refresh, not only when the record changed: binding the comments again turns every note back on, answered ones too.

**`active.ts`.** Taking a row away ends its note session, and ending a session can save, which tells the tab. The row is forgotten first. When it was not, an answer that crossed a rewording recursed until the stack was full.

**`edit-view.ts`.** Three kinds, three readings. A long paragraph with its change at the end read as two equal lines once the card cut them to three, so the pair is cut around the change. The two reset tags are Lahe's own, because HTML has no element for "not bold", and are said in words.

**`edits.ts`.** Undo gives up the focus first, because the rail does not remove a card that holds it, and an empty card stayed behind. Every edit can be undone, a handled one too: the undo then asks the agent to take the change out. A row the undo made is drawn again once the undo has returned, because it was first drawn before its event was queued.

