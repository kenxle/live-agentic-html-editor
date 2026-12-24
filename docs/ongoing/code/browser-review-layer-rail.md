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

## `rail-chords.ts`: the keys that hide and open the rail

They are heard on the document in the capture phase. That beats a deck that binds every key, and it hears a press inside the rail before the closed root's own fence stops it.

Opening by key puts the focus in the rail, and closing gives it back to whatever had it, only if the rail had it at that moment: someone who closes the rail while writing on the page keeps the caret. Hiding a control does not take the focus off it; Firefox leaves it there while its window is in the background, so the rail lets go by name first. Lahe's own host never counts as the place the focus came from.

## `style-desk.ts`: the styles the panel names

A style picked by key is kept like one picked by mouse: the key made the choice. A list that Lahe did not answer changes nothing, because a server that is restarting has not removed a style; a list that came without the previewed style ends the preview. One wait for the agent at a time for each style. A name it does not know yet is null, and it learns the previewed one from what the reload kept.

## `send-button.ts`, `locked-controls.ts`: Send buttons and locked fields

A rail refresh repaints every Send button, so one that is right must not be written: with seventy cards, those writes made typing lag. A locked Send button is never disabled, because a disabled button cannot say why.

Every button that sends carries `data-lahe-send`; whoever builds one paints it, and the rail repaints them all when Hold flips. With Hold on nothing reaches the agent until it is released, so the button says where the words go. The tip is drawn by `SEND_TIP_CSS` at once, with no native `title`, which would show late and say it twice.

A window that lost the review to another one used to disable its boxes. A disabled control swallows the click, so a reviewer got a dead box that said nothing. A locked one keeps its events, so its owner can answer the click with the way out, and says where the review is in its placeholder. Tab, Escape and the arrows are not typing keys: they are how a keyboard reviewer moves through the rail.

## The rail's words and rules

What the rail says, what it decides and how it looks, in modules with no page behind them.

**`rail-types.ts`.** The tabs, replay and the entry file are written against this interface. Everything a caller may do is here; what only specs ask of the rail is in `rail-report.ts`, because the rail's root is closed and nothing outside can look in.

**`rail-names.ts`** holds what other files compare with. The card marks are there because the stylesheet and the cards must spell them alike.

**`rail-theme.ts` and the `*-css.ts` files.** `:host { all: initial }` keeps the page's fonts and colors out: a closed root stops selectors, not inheritance. The page picks light or dark, not the system. Dark keeps the relationships and not the numbers: the card and the rail are the lit surface and the pane behind them is the ground, and the washes are the dark paper with the hue mixed in. The five rule files are joined in the order the rules cascade, so a file holds one stretch of the sheet and not one region. A fly-out is placed as fixed, because the rail clips. A chip needs `min-width: 0`, or one long path pushes it wider than the rail. The late card and the held card carry their meaning on the whole border, never a stripe on one side. There is no transition on the rail's width: a rail that eases toward the pointer feels broken while it is dragged.

**`status-words.ts`.** One line says whether the work is stored and whether the agent is on it. There were two once, and they contradicted each other in front of the reviewer. The rail should say only what it knows. A machine at a load of 90 answers late, and telling its owner to restart Lahe, or to hand the work to a second agent, costs more than the wait. A window that lost the review, or one with an older helper, names that instead. The monitor's heartbeat is every 15 seconds, so three quiet minutes are twelve missed beats: before that the line says when the agent was last heard from. The agent half rides only on "Stored", the one state in which an agent could have had the work. An age is worked out from a time on every reading, never taken from the answer, because the helper repeats an unchanged answer for as long as nothing changes. A session's name is filled in literally, and a name read off a page's title is never put in the hand-off message: that text is a new agent's first prompt.

**`agent-answer.ts`** reads the server's answer once, from `unknown`. A state it does not know says nothing: a rail that invents a sentence for an unfamiliar string is worse than a quiet one.

**`card-wait.ts`.** An answer that the page did not bear out is still an answer, so its card is never late. A held or refused item never reached the agent, so nobody is slow. `waitsOnAgent` is asked first, because most cards are done and need no other question.

**`card-words.ts`, `run-summary.ts`.** A folded line has one source per kind, and falls through to the others: a blank line is a card the reviewer cannot tell from the one above. A draft that changes nothing is not drawn, because its card showed the whole block struck through, which reads as a deletion.

**`choice-answer.ts`** uses the words of the button the reviewer pressed. It asks `getElementsByClassName`, whose list the browser keeps live, rather than searching the page with a selector for each card.

**`turn.ts`.** The one builder for every turn on every card, so the reviewer's words and the agent's look the same everywhere.

**`toast-swipe.ts`.** A flick is a shortcut past the full throw, not a way to lose a message with a twitch. Speed is read over 12 ms, because WebKit and Firefox deliver several moves in one millisecond.

## The pieces that stand alone

Each draws one thing that is not a card: the head's five controls, the search and filter, the problem chips, the two questions in the footer, the toasts, the grip, the pill and the move between it and the rail. `rail-pieces.ts` makes them again at each mount. The facts that outlive a remount are kept by the rail.

**`elements.ts`.** A write that changes nothing is not made. Losing the focus happens between a press and its release; writing the same words into a button at that moment swaps its text node, and WebKit then drops the click.

**`popover.ts`.** One thing hangs over the rail at a time, and nothing is listened for on the page while nothing is open. There are two listeners, because the root is closed: the document sees a press inside the rail as one on the host, so with that listener alone the menu closed before its item was clicked and Export did nothing. The filter, the menu, the shortcuts, the PDF tray, the style list and a card's menu all share the one rule. A new scheme closes whatever is open except the style list, whose own preview is what changed the scheme.

**`head-menu.ts`.** A group opens on hover and shuts a moment after the pointer leaves, unless the pointer is back on it by then: a busy page can run the timer before it has handled the return.

**`pane-search.ts`, `pane-head.ts`.** CSS cannot match text, so a search marks the cards that do not hold the words. While something is typed, only a card that changed is read again, and only by the pane it is in now: a card that changed and then moved tab was once judged by the search of the tab it had left.

**`failure-list.ts`, `chip-rows.ts`.** A standing problem says how things are now, so it is not read back after a reload, and raising it again never counts. Clearing a code with no chip must write nothing: sync does it on each good poll. A chip that did not change is not drawn again, so a "Copied" answer, an opened Details and a press in progress survive another chip coming or going. The raw error of a failure waits behind Details, except the list of broken choices, whose remedy introduces it.

**`toast-stack.ts`, `toast-screen.ts`.** The reviewer works with the rail closed, so an answer behind it is one nobody reads. The clock starts at the first frame that drew the toast: a hidden tab has no frames, so the clock waits for the reviewer. A toast takes no focus, binds nothing on the page, and is removed at the end of its fade, because a clear box over someone's page eats clicks. A swipe's speed is read from the events' own times; moves delivered together on a busy machine read as a throw.

**`end-panel.ts`.** The focus lands on the way back and not on the door. A rebuild of the page drops the question, since a reviewer who cannot see it cannot answer it.

**`refusal-panel.ts`.** A refusal is a fact, not one drawing: an app that navigates builds the rail again, and the chip told the reviewer to press a button that was gone. So the rail keeps the fact and draws it again. Hiding the panel takes the focus off it, because WebKit keeps the focus on a hidden button until it next draws, and every key until then counts as the rail's own.

**`pill.ts`.** A corner and two offsets, not a point: a phone turns and an address bar slides away. `touch-action: none`, or the browser takes a finger's drag as a scroll.

**`rail-grip.ts`.** Nothing moves with a transition: a rail that eases toward the pointer feels broken. The chosen width is kept as chosen and cut to the window when drawn. A double press is read from the presses' own times, so two slow presses delivered together do not reset a width.

**`rail-morph.ts`.** The state changes at once and a copy moves. The copy holds the frame and the cards a pane can show, from its top: a copy of every card was about 15,000 nodes on a large review, twice per toggle.

## The cards

**What the rail promises.** It updates in place. The tool before Lahe rebuilt every card on every repaint, and a half-reworded comment went with it, because a node that is removed never says it lost the focus. So there is no "draw the list". A card with the focus is not removed and not moved, since moving a focused element takes the focus off it in every browser.

**`card-list.ts`, `card-facts.ts`, `card-view.ts`, `card-node.ts`.** What is known about a card is kept apart from its node, so a remount draws again and forgets nothing. A card is drawn from a `CardView`, a flat list of plain values: the new one is compared with the one on screen, and what differs is written. Both tabs name every card again on each refresh, and a card that did not change costs that comparison and nothing else. The store hands out copies, so two equal records are never the same object. The caption's date depends on the day, which is why the day is part of the comparison. What exists only while the rail is on the page (each tab's order, the watches, how a node is built) is `card-frame.ts`. **Trap:** a value a card shows but the view does not hold is never drawn again.

**Cards that are coming (`expectCards`, `coming-cards.ts`, `coming-order.ts`).** During the load of a large review the rail is told which records have no card yet. It counts them, so a tab says 200 from the first task on and never counts up. It keeps their place: records of one time are ordered by when they came in, and pieces would come in another order than all cards at once. Folding a whole tab folds them too, or the cards that came after the click would stand open. While cards of a pane are coming, the pane keeps its search field and says nothing about being empty: it said "No unanswered or active threads" under a tab that said 43. The note box is not shown in that time either, unless the reader is in it: alone at the top of the pane it was pushed out of sight by the cards, just as someone reached for it. `countFor` still counts drawn cards. The order they come in is the pane's own, top first, so that each comes in below the ones the reader looks at. A card that is let in by name can stand below cards that come later, and there the browser's scroll anchoring holds the reader's place.

**`pane-order.ts`.** The order is a sorted list, because looking for a card's place from the top read 130,000 attributes to refresh 400 cards. Equal times keep the order the cards came in. A card that waits for the reviewer's focus or press keeps its old entry until it is placed: the list says where the nodes stand, not where they should, and the cards placed meanwhile are compared with that.

**Cards that follow the agent.** An answer about the agent, a status and the passing of time change only cards that are waiting, so only those are looked at (`followsTheAgent`). A new thing that such an answer can change on a card must be named there, or the card shows it only at its next own change. A new failure or a refusal changes the dot and no card.

**`press-watch.ts`.** A click goes to a card only if the press and the release hit the same standing node. WebKit moved the node under the press and the click was lost. So no card moves from the press until just after the release. The watch covers cards only: a press on a button in the footer holds nothing back.

**`card-attach.ts`, `card-click.ts`.** The tabs put their own nodes in a card, and the rail keeps them in order. A node is moved only when it stands wrong, because moving it takes the focus and the words selected in it.

**`quote-more.ts`.** Whether a passage needs "show all" can only be measured on screen. All the passages that changed are measured in one frame, reads before writes. They are measured again when the rail's width, the open tab, the filter or the search changes, since a passage nobody can see has no height.

**`held-queue.ts`.** Hold keeps events back; it does not change the record. So "held" is a drawing: a ready item with an event still queued. The queue is read once per refresh. `setCardState("ready")` must not undo the drawing, since the Active tab calls it right after each card. A card that goes takes its place in the count with it.

## The frame and what ties it together

**`rail.ts`** builds the rail, mounts it, and hands every call to the file that answers it. What each file decides is in its header. `rail-messages.ts` holds what happens when sync says something, `rail-view.ts` what happens when the reviewer opens, folds or switches, `rail-draw.ts` what is drawn after either. `src/layer/overlay.js` only forwards here, for the callers that are still JavaScript.

**`rail-refresh.ts`.** The counts, the pill, Hold and the Send buttons are drawn once at the end of a batch, however many cards were in it. Batches nest. A batch that throws still draws, or the counts would stay old until the next one.

**`rail-memory.ts`.** One bucket, written whole, so every field goes in each time. Leaving one out was how folding the rail lost the pill's place. Folding a whole tab writes it once.

**`listener-list.ts`.** One listener that throws does not stop the others. Folding a tab tells its listeners once per card and says when more are coming (`more`), so a listener that saves or draws does it at the last one.

**`rail-size.ts`** publishes the room the rail takes, so a page can keep clear of it. It stays published while the rail is collapsed.

**`overdue-notice.ts`** remembers which waits were told in session storage, so a reload does not tell them again and a new wait does.

**`render-note.ts`.** The helper marks a page it drew without pandoc and says why. Only a missing pandoc is something the reviewer's agent can fix, so only that one asks for an install, and so does a reason this rail does not know.

**`rail-report.ts`, `style-report.ts`.** What only browser specs ask. They read the nodes, so a report cannot agree with a fact that was never drawn.

## `tabs/`: the Active tab and the edit rows

A card remembers the record it shows (`record-memory.ts`, told below with the Done tab).

**What the rail works out for itself.** A card's "held" chip is not in its record: it comes from the outbox. The comment and edit listeners of the tabs run before the event is queued, and the status line repaints only when it changes. So while Hold is on, a tab draws again any card whose chip still says ready (`held-chip.ts`).

**`draw-each.ts`.** One record that cannot be drawn is left out and said once. It once ended the refresh, so every card after it was missing.

**`message-box.ts`.** What is in the field is the truth, and the stored draft is a copy of it. The old boxes were filled from storage at each refresh, so a full storage emptied them. A card has one box: before an answer it adds to the comment, after one it continues the thread. When the answer lands under the reviewer's hands, the caret goes along. A box that disappears sends the next keys to the page, and the page may have shortcuts.

**`active-row.ts`.** The note is the field: "do we really need a button for 'reword'?" The node the reviewer reads and the node they type in are one, since swapping them on click is a row rebuilt under a caret. The words of "Add another message" join the comment and open no round, because a round is a finished exchange. Whether a note can be typed in is said again at every refresh, not only when the record changed: binding the comments again turns every note back on, answered ones too.

**`active.ts`.** Taking a row away ends its note session, and ending a session can save, which tells the tab. The row is forgotten first. When it was not, an answer that crossed a rewording recursed until the stack was full.

**`edit-view.ts`.** Three kinds, three readings. A long paragraph with its change at the end read as two equal lines once the card cut them to three, so the pair is cut around the change. The two reset tags are Lahe's own, because HTML has no element for "not bold", and are said in words.

**`edits.ts`.** Undo gives up the focus first, because the rail does not remove a card that holds it, and an empty card stayed behind. Every edit can be undone, a handled one too: the undo then asks the agent to take the change out. A row the undo made is drawn again once the undo has returned, because it was first drawn before its event was queued.

## `tabs/`: the Done tab's rules

What an agent's answer does, says and marks, with no page behind it ([B7 and B8 spec](../../features/20261112.01_typescript_migration/slices/B7-B8-spec.md), part B8a). `done.ts` and `arrivals.ts` act on what these modules decide; the next section has them and the cards.

**The tabs draw what changed (`record-memory.ts`).** Every event of a review ends in a refresh of a tab, and every load delivers every answer again. Drawing all cards each time cost 0.4 s for the Done tab with 400 handled records, and 2 s for a load's answers. So a card remembers the record it shows. The store hands out one-level copies, so comparing the top-level fields is enough: a record nobody wrote keeps its nested objects. Whoever changes a nested object in place breaks this. What a card shows that is not on its record (the day, a choice button's words) is compared beside it. Two kinds of card are drawn again when the rail shows another state than the record's: a tool round, and a record storage refused. Another tab names their state from storage alone.

**`reply-events.ts`** reads one event of the poll from `unknown`, once. An event it cannot read is dropped and cannot stop the ones after it.

**`reply-fold.ts`.** An answer belongs to the revision it names. An answer to a comment that is being reworded waits: the server took it before it heard of the first key. An older answer to the same revision, delivered again, is not news; an agent once answered twice, 15 seconds apart, and each load told the first answer again. Two answers can also carry one time, and then neither is older: each replaced the other at every load, and the record grew. So an answer already kept under the current one is not news either. A handled fix is expected to change its passage, so its "could not be matched" goes with it. The "older version" notice is for an answer that the reviewer has not seen; about one that is already in the thread it was false.

**`record-keeper.ts`.** The poll has moved on by the time an answer is applied, so an answer that cannot be stored must be kept, or it is gone until a reload. A kept answer never covers what was written since. If the reviewer started rewording, the stored words are shown and the answer waits; at a newer revision it is dropped, and the next load delivers it again. While storage stays full a refresh tries one record and moves it to the back, so many kept records do not make a refresh slow.

**What outlives a remount.** The poll delivers an answer to a page once. So the answers that wait and the records that are kept are held by the store object (`pageFor` in `arrivals.ts`), not by the tab. A client-side move or a taken root builds a new tab and must not lose them. An answer that waits for a record of another page of the review is kept until that page is back.

**When a waiting answer is applied.** The comments tell this tab that a rewording ended before `review/after-save.ts` has posted the record and drawn its card. An answer applied inside that telling would be drawn over by the older record. So the tab refreshes in the microtask after it.

**`read-marks.ts`.** Marks are read once and written once for a batch, and each newly read answer is posted after the write, in the order the answers came. One write for each answer made a load's work grow with the square of the review.

**`visits.ts`.** The badge clears on arrival, and the cards keep their mark for the visit: the badge said four, and the reviewer has to see which four. Opening the rail on the tab it was on is a visit too. A folded card is not read, its words are off the screen. A refused window opens the rail by itself, so that is not a visit, and such a window writes no mark: the marks are shared with the window that holds the review.

**`reply-words.ts`** holds every sentence. `noticeOf` answers `undefined` for a record that asks for no line, so a line another file set stays, and `null` for one whose line must go.

**`reply-toasts.ts`.** The message, not a count: a count costs the same interruption and says nothing. Running out of time is not reading. What was told is kept outside the tab (`lifeOf`), because a client-side move builds the tab again and once told everything again. When one of the answers a count names is read, the count is false, so it goes and the rest wait for the next sweep. A sweep that comes due in a read-only or hidden window is remembered and run later, never dropped.

**`thread-view.ts`.** Only the start of a thread folds, so what is below the line reads in order. A round that needs an answer is never folded.

**`proofread.ts`.** The proofreading question has exactly two answers, so it gets two buttons. The fixes shown are the ones the button applies.

**`continuing.ts`.** The event is queued before the record is written, because the event holds the whole record: whatever fails after it, the agent gets the words. There is no Reopen button. Sending words is what reopens an item, and now always says why.

## `tabs/`: the Done tab and its cards

**`done.ts`** puts the pieces together: what a visit marks, what a refresh draws, what happens after a follow-up is sent. A batch goes events, marks, one refresh, toasts. After a follow-up the tab refreshes a second time, because `onContinued` lets the Active tab name states from storage alone. `readOpenTab` waits for the claim: a mark written before the page could post was never told to the helper.

While a load is under way the tab reads every record and draws those that are in (`coming`). The read marks are written from the list the tab is given, so a shorter list would drop the marks of all the others. `news` in `arrivals.ts` says which answers of a poll would change a card, and only those bring one in.

**`arrivals.ts`** applies what the poll delivers, and holds what must outlive the tab (`pageFor`, above).

**When the answer lands under the reviewer's hands.** The words and the caret go to the follow-up box in the same task (`handOver` in `done-cards.ts`). A box that disappears sends the next keys to the page, and the page may have shortcuts. It happens before the rail is told of the answer. A browser takes the focus off one field before it gives it to the next, and in between nothing in the card holds it. The rail moves a card to its new pane at that moment, so a handled card told first would go to Done, out of sight, with the caret. The same when the caret stands in the note and nothing was reworded. Words that were typed in "Add another message" and left there go along too, without the caret: with a full storage no draft holds them.

**`done-cards.ts`.** One place for each fact: the agent's words are the rail's, the change is the edit row's, the reviewer's words are this row's. The page check's round is between two tools and is drawn nowhere. The order of the calls for one card is fixed, because the drawn tree depends on it. Whatever is taken off goes through `detachCardNode`: a node only removed from the page comes back at the rail's next mount. A card the rail made again gets its nodes back, the same ones, so words that no draft holds are still in the box. A record of a page that was left keeps its thread and box, because its card stays too.

**`thread-node.ts`.** The rounds that say the same keep their nodes, and so does the earlier line, so the focus and a selection inside a thread survive a refresh. The day counts, because the times are written by it. The thread folds again when it gets longer.

**`question-node.ts`.** A question is an agent standing still, so it is the loudest thing on a card: place, a border all the way round, the largest words. It has no button of its own, because the box is right below it. The proofreading question has exactly two answers, so it gets two. Their lock follows the window at once (`lock`); it used to wait for a refresh.

**`done-types.ts`** holds what the tab needs of the store, the rail and the comments. `onChange` alone is required of the comments, because a rail with no page behind it has nothing to paint.

**`turn-time.ts`** writes a time only when it differs. `setTurnTime` in `turn.ts` writes always.

## `zoom.ts` and its parts

The button and not the click, because on an app page a picture is often a link. The page's DOM is only read. The copy lives in a closed root, where the ids that Mermaid styles by cannot meet the original's. It is laid out at its zoomed size and not scaled, so the browser draws the lines again. Keys are caught on the window, before the layer's own chords: the edit chord over an open view once started an edit behind it.

**What earns a button.** A wide flowchart shrunk to the page width is often under 120 px tall, so a shrunk drawing, or one Mermaid drew, earns one below that. A shrunk drawing also needs 300 px on its longer side: a 64 px logo drawn from a 512 px viewBox is shrunk, and is an icon. A drawing's width and height in px come before its `viewBox`, which is in user units and not pixels.

**Where it stands.** On the part of the picture in sight, left of the open rail. The picture's own corner is off screen on a tall graph scrolled past its top, and under the rail on a wide one. Whether the rail is open comes from the entry file: the room the rail publishes on the page stays published while it is collapsed.

**A picture is judged once** while the pointer stays on it, because judging measures it and reads its computed style, and a diagram has hundreds of parts to move over. A scroll or a resize changes what is under a still pointer, so the answer is forgotten then. Only a yes is kept: a picture that is still loading or fading in is judged again at the next move.

**The keyboard.** WebKit tells the focus before it scrolls the focused element into view; Chromium and Firefox scroll first. So a picture below the fold has no part in sight yet, and the button is tried again at the scroll that follows.

**Nothing in the copy acts.** A Mermaid `click` node is a link or a handler, and in the view it would take the reviewed page away or run its script. So the links and handlers are removed, and a click in the view is also refused.
