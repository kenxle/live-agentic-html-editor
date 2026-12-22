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
