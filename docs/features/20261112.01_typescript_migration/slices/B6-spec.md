---
read-when: Building or reviewing slice B6 of the TypeScript migration.
---

# B6 spec: the rail, rebuilt as 56 modules in three merges

This slice converts `src/layer/overlay.js`: the panel beside the page, its cards, its status, its menus, its toasts and the pill. It is a rebuild to the behavior below, test first, not a translation. Statements are numbered R1 to R118.

**The rule everything serves.** The rail updates in place. A card that holds the reviewer's focus is never made again, moved or emptied, and a refresh writes only what is different. Today the first half holds and the second does not.

**The cut.** Three parts, each merged alone, each leaving the product working: **B6a** the words, rules and styles; **B6b** the pieces that stand alone; **B6c** the cards and the frame. B7, B8 and B9 can start after B6a. Section 11 has the cut.

Sources read: `CLAUDE.md`; the plan, the target layout and the progress page; the B4 spec whole with `B4.md`; the parts of the B1, B2 and B5 specs that name the rail; `docs/ongoing/code/README.md`, `browser-review-layer.md`, `browser-review-layer-rail.md`; `PERFORMANCE.md`; the rail half of `STYLE_GUIDE.md`; `item_lifecycle.md`; every board row that names the rail; `overlay.js` whole; the callers in section 3; the tests in sections 6 and 8; the modules already in `rail/`, `storage/` and `protection/`. Skimmed, not read whole: `BRAND.md`, `STYLES.md`, `review_round_trip.md`, `browser-review-layer-review.md`, `-storage.md` and `-anchoring.md`, and the older slice reports.

Line numbers are from `c87dbcfe`. Where this spec says **proved**, a script ran it (section 12 lists the runs). Everything else was read.

## 1. Scope

`src/layer/overlay.js` has 9,051 lines: 5,884 of code, 484 of them the stylesheet. It registers as `overlay`.

### New modules

All under `src/browser/review-layer/rail/`. Every one is planned under the 400-line limit. The largest are `card-list.ts`, `rail.ts` and `card-css.ts`, at about 330 each. A module that passes 400 is split by the builder, not waved through.

| Part | Module | One job |
| --- | --- | --- |
| a | `rail-names.ts` | The names other files compare with: tabs, filters, statuses, card marks, why a toast left |
| a | `rail-types.ts` | The `Rail` interface. Types only |
| a | `rail-theme.ts` | The color tokens, light and dark, and the whole stylesheet put together |
| a | `frame-css.ts`, `head-css.ts`, `card-css.ts`, `foot-css.ts`, `toast-css.ts` | The rules for one region each |
| a | `icons.ts` | The drawings |
| a | `head-words.ts`, `end-review-words.ts` | The words of the head's controls, and of ending a review |
| a | `agent-answer.ts` | Reading what the server says about the agent, once, from `unknown` |
| a | `status-words.ts` | Every sentence about the connection and the agent |
| a | `card-wait.ts` | Whether one card has waited too long |
| a | `card-words.ts`, `run-summary.ts`, `choice-answer.ts`, `time-words.ts` | What a card says it is about, and when |
| a | `card-place.ts` | Which tab a card is in, and what it stands before |
| a | `turn.ts` | One turn of a conversation |
| a | `rail-width.ts`, `toast-swipe.ts` | The rules of the two drags |
| b | `elements.ts` | Making a node, and writing to it only when something differs |
| b | `popover.ts` | One way to open and close everything that hangs over the rail |
| b | `head-menu.ts`, `shortcuts-panel.ts`, `pdf-tray.ts`, `style-dropdown.ts`, `pane-head.ts` | The five things that hang from the head or a pane |
| b | `pane-search.ts` | Narrowing a pane to words |
| b | `failure-list.ts`, `chip-rows.ts` | Which problems stand, and drawing them |
| b | `clipboard.ts` | Copying, with no false success |
| b | `end-panel.ts`, `refusal-panel.ts` | The two questions in the footer |
| b | `toast-stack.ts`, `toast-screen.ts` | Which toasts stand and for how long, and drawing them |
| b | `rail-grip.ts`, `pill.ts`, `rail-morph.ts` | Widening the rail, the collapsed pill, and the move between the two |
| c | `rail-memory.ts` | The preferences, read once and written whole |
| c | `held-queue.ts` | What Hold is holding, asked once |
| c | `card-view.ts` | What a card shows, as data |
| c | `card-node.ts`, `quote-more.ts` | One card's nodes, and whether its passage is cut off |
| c | `pane-order.ts`, `card-list.ts` | The cards' order, and the cards |
| c | `status-dot.ts`, `wait-banner.ts`, `overdue-notice.ts`, `hold-button.ts`, `tab-strip.ts`, `empty-pane.ts` | One piece of the frame each |
| c | `rail-frame.ts`, `rail.ts`, `rail-report.ts` | Building the frame, the rail itself, and what it reports for the specs |

`target_layout.md` names one file, `rail/overlay.ts`. No module has that name: nothing in it would be the overlay.

### Other files that change

| File | Part | Change |
| --- | --- | --- |
| `src/shared/manifest.js` | a, c | a new entry `railParts` before `overlay.js`; then `overlay.js`'s entry becomes `rail.ts` |
| `src/layer/zoom.js` | a | reads the tokens from `LAHE.railParts` and keeps only `--dim` (section 10) |
| `rail/conflict-toast.ts` | a | imports `ToastGoneReason` from `rail-names.ts` and drops its own copy |
| `src/layer/index.js` | b | the end of a review passes `detail` (R98) |
| `test/unit/layer_leaves_bridge.test.js` | a, c | the exported names |
| three browser specs | b, c | section 8 lists the lines |

## 2. Behavior

"Held by focus" means the closed root's active element is the card or inside it.

### Where a card is, and in what order (`card-place.ts`, `pane-order.ts`)

- **R1. Two tabs.** Active and Done. A card is in Done when `displayState(item)` is `handled`, else in Active. An open tool round therefore stays in Done. The old tab name `edits` means Active in `selectTab` and `setSearch`; any other unknown name throws.
- **R2. The order.** Newest activity first. Activity is the reply's `at`, else `updated_at`, else `created_at`; one that is not a date sorts last. Between equals, the card made later stands first. Every kind of card follows the same rule.
- **R3. Order is DOM order.** No card carries an inline `order`. The pane's head has `order: -1`, the rows filed elsewhere 8 and the note box 9, so they stand where they do whatever the DOM order is.
- **R4. A card held by focus is not moved.** Its place changes in the record and not on screen. It moves the moment focus leaves it, on the root's `focusout`. Proved: a held card with the newest activity stayed at position 15 and went to 0 after.
- **R5. A card already in place is not touched.** The order is kept as a sorted list. Placing a card compares it with its two neighbors; only a wrong one is looked up, by halves, and moved with one insert.
- **R6. A held card does not disturb the others.** While it waits, its old place in the list is kept with the activity it had. Today other cards compare themselves with its new activity and can land wrong around it, and stay wrong (D9).

### What a card shows (`card-view.ts`, `card-node.ts`)

- **R7. From top to bottom:** the head (fold chevron, kind, time or wait, state chip), the folded line, the passage, the body, the badges, earlier replies, the agent's reply, the continuation, the notice. The body holds nodes put in by `prependCardNode` and then those by `attachCardNode`, each in the order given.
- **R8. The kind** is Comment, Edit, Deletion, Formatting, Note or Choice. The time is the record's `updated_at`, else `created_at`, as month, day and time, with the full date on hover.
- **R9. The state chip,** first match wins:

  | When | Words | `data-state` |
  | --- | --- | --- |
  | the server refused the item | Not sent | `refused` |
  | handled, closed by the reviewer | Done, with `data-lahe-closed-by` | `handled` |
  | ready and not held, and the current reply is a question that is not a tool round | Question | `ready` |
  | draft | Draft | `draft` |
  | ready | Open | `ready` |
  | ready, Hold is on, and one of the item's events is still queued | Held | `held` |
  | handled | Done | `handled` |
  | not handled | Open | `not_handled` |

- **R10. The card's own `data-state`** is the state and never `refused`. A card made by the reviewer's hands (edit, deletion, formatting) carries `data-lahe-hand-edit`.
- **R11. `setCardState(id, state)`** draws that state and keeps it in the card's facts. Naming `ready` for a held item still draws Held. An unknown state throws. An unknown id gives null, here and in every card call that gives a handle.
- **R12. A quiet draft is not drawn and not counted:** a draft at the start of an empty page with no words, and an edit or formatting draft that changes nothing yet (same words, same bold and italic, no new, removed or retyped block). It is still a card, and shows at the first change.
- **R13. The passage** is the record's quote, two lines at most. When it is longer it reads as a button; a click, Enter or Space opens it out or shortens it. New words close it again.
- **R14. When the passage is measured.** Once after its words change, once when its pane is first shown after that, and on hover. All waiting passages are measured in one frame: every one read, then every one written.
- **R15. Badges** are the failures set on the card, one per code, in the order set. The server's refusal comes first unless its code is already there. Setting a code again replaces it.
- **R16. The agent's reply.** `setAgentMessage(id, reply)` draws one turn: the agent's name (`agent` when there is none), or "Question from <name>" for a question, which also gets the loud look. The words are the reply's text, else its reason. `null` takes the turn away. Earlier answers to the same revision (`reply.previous` on the record) stand above it, each with its text and its reason when they differ.
- **R17. Text is text.** Every word from a record, a reply, a file name, a session name or a style reaches the page as text, never as markup.
- **R18. The notice** is one line, drawn until it is replaced or cleared, in a polite live region. Setting the same words again announces nothing.
- **R19. Drawing again writes nothing.** A card drawn again from the same record, reply, notice, badges and day makes no write to any node. The caption times also depend on the day, so the first refresh after midnight adds the date.
- **R20. A node is never replaced.** The card's node, its body and every attached node are the same objects for the card's life. Turns drawn by the rail itself are rebuilt only when their words differ.

### Putting things in a card

- **R21. `attachCardNode`** appends to the body. A node already there stays where it is. Nothing moves when the node itself holds the focus: then it returns null. A node without the focus is added even to a card that has it.
- **R22. `prependCardNode`** puts a node first in the body. `attachCardContinuation` puts it after the agent's reply. `detachCardNode` takes it off and forgets it; false for an unknown card.
- **R23. Attached nodes outlive the frame.** After an unmount and a mount they are back in their places, with what was typed in them.
- **R24. With no document** every call works on the facts and gives a handle with null nodes.

### Removing a card

- **R25. `removeCard`** gives false and does nothing for an unknown card or one held by focus. Otherwise the card, its open menu and its place are gone.
- **R26. `releaseCard(id, tab)`** removes the card when it is in that tab, or when the store no longer has the record. Otherwise it stays, because the other tab still draws in it. An unknown tab throws. A rail with no store keeps the card.

### What a refresh may write

- **R27. The box someone is typing in.** No refresh, poll, status change, reply, remount or theme change writes to, moves or blurs a field, or anything the caller attached. The rail writes only to nodes it made. Proved for today's rail: with focus in a card's box, a refresh of every card kept the words, the caret, the focus and the pane's scroll.
- **R28. `batchCards(run)`** runs `run` and draws what belongs to the whole rail once, when the outermost batch ends, before it returns. It returns what `run` returned, and also draws when `run` throws. Outside a batch each call draws at once.
- **R29. What belongs to the whole rail:** the two tab counts, the pill's count, the empty lines and the Hold count. The counts are kept as cards change and never counted again.
- **R30. Tab counts** are the cards in the tab that are not quiet drafts. The filter and the search never change them.
- **R31. The pill's count** is `open (total)`: cards that are neither quiet nor handled, then every card. With no card it is hidden.

### Finding and folding

- **R32. A click on a card** outside its head calls the `onCardActivate` listeners. It does not when it landed on a control, a link, a label, something editable or inside `data-lahe-no-jump`; when the pointer moved more than 4 px in total since the press; or when text is selected inside the card.
- **R33. A click on the head** folds or opens the card, with the same exceptions. So does the chevron.
- **R34. A folded card** shows its head and one line, and `1 new` or `question` when the Done tab marked it (`question` wins). The line is cut at a word at 60 characters: for a comment the quote, else the note, else the change; for a note the note, else the quote, else the change; for a hand edit the change, else the quote, else the note; for a run the first line of its summary; for a choice the pressed button's own words, else the quote.
- **R35. Folds are remembered** per review and card. `setCardsCollapsed(tab, folded)` folds every card of a tab, tells each listener once per card that changed, and **writes the preferences once** (today once per card).
- **R36. `revealCard(id)`** clears a search that hides the card, and puts the filter back to All when the filter hides it. It never opens the rail and never unfolds.
- **R37. A listener that throws** does not stop the others or the rail. This is so for every `on...` below except `onCardClose` and `onAction`, whose errors reach the caller.

### Marking a thread done

- **R38. The chip is a button** only when someone listens with `onCardClose`, the server did not refuse the item, and its drawn state is ready or not handled with a record that is outstanding. A held card's chip is a plain label. A plain chip folds the card like the rest of the head.
- **R39. It opens a menu** with one item, "Mark as done". Choosing it calls the listeners with `done` and closes the menu; if the card can no longer be closed, nothing is called. Enter or Space on the chip opens the menu with the item focused. The menu closes when the card stops being closable.

### The panes: filter, search and the empty lines

- **R40. The filter** is All, Comments or Edits, one pick for both tabs, remembered per review. It hides cards by the attribute of R10, in the stylesheet. Any other name throws. When it hides every card, one line says so.
- **R41. The search** narrows one tab to the cards whose words contain what is typed, ignoring case and runs of spaces. It reads the words a card shows and leaves out buttons, fields, times and the state chip. It combines with the filter. It is kept across a remount and never across a reload.
- **R42. While something is typed,** a card that arrives or changes its words is matched again, and only that card. "Nothing here matches" shows when cards exist and none is left.
- **R43. The empty line.** With no drawn card in Active, the pane says how to start. On a page with no content block it shows the four "Nothing written yet" lines instead, naming the file when the page has a marked file title. The page is asked about its blocks only while Active has no drawn card, and never again once it has had one block.
- **R44. The missing pandoc line** shows when the page carries that meta tag at mount. Words unchanged.

### The status dot, the banner and the late cards

Section 5 holds every sentence, what triggers it and what it says instead.

- **R45. One reading.** The dot, the screen reader's status row, the banner, the pill, the notice and the late cards come from one `StatusView`, made once per change.
- **R46. When it is made again:** the storage status changed, the server's answer about the agent changed, a standing failure came or went, Hold flipped, a card began or stopped waiting, or 30 seconds passed while something is waiting or was heard from lately. With nothing waiting there is no timer.
- **R47. The agent half** is added only when the status is Stored. With a wait of 30 seconds or more it says the state and the wait; under it, listening or not listening; nothing when the server cannot tell.
- **R48. Loud** follows `livenessOverdue`: 2 minutes with nobody listening, 10 minutes with someone, never while the agent works. R74 adds one condition.
- **R49. The banner** shows exactly while the line is loud. It names the agent to check when it has a name that did not come from the page's title. Its button copies the hand-off message; on success it says so, on failure it shows the message to select.
- **R50. A late card** is one whose own wait is loud under the same rule. It gets the amber ring and "waiting <age>" in place of the time. Never late: an item refused, held, already answered, a draft, one the page check holds open, and any card while the status is not Stored.
- **R51. The pill** is late exactly while the banner is up, with the wait and the banner's sentence. Held comments win over late: `3 held`.
- **R52. One notice per crossing.** When the banner goes from hidden to shown, one toast is raised, keyed by review, item and the start of its wait. The key is kept in session storage, 50 at most, so a reload does not raise it again. While presenting nothing is raised and nothing is spent.
- **R53. The dot copies** the hand-off message, or the standing failure's own message, when its tip says so. The tip then says what was copied until the pointer leaves.
- **R54. The footer's caveat** about a second browser profile shows only while the status is "kept locally" and `setLimitNote` gave words.

### Hold

- **R55. The queue is asked once per refresh.** While Hold is on, one refresh makes one call to `pendingEvents`, and from it come the held cards, the count and the pill. While it is off, none.
- **R56. The count** is the ready items with a queued event, each once. Drafts do not count.
- **R57. The button** reads "Hold sending messages"; while held, "Send messages live" with nothing queued, else "Send N held messages".
- **R58. Flipping** writes the store, draws, and on release runs the `hold-release` action. It gives false when it could not.
- **R59. Send buttons are painted when what they say changes:** Hold flipped (here or in another window, seen at the next refresh), the send key changed, or the rail was mounted. Otherwise a refresh does not look for them. Every builder of a Send button already paints it when it makes it.

### Problems at the foot of the rail (`failure-list.ts`, `chip-rows.ts`)

- **R60. One chip per code.** Raising a code again counts up, unless the failure is a standing one: then its detail is updated, and nothing at all happens when the detail is the same.
- **R61. Dismissed stays dismissed,** across reloads, until storage is cleared: raising the code again gives null and draws nothing. `clear(code)` removes a chip because its condition ended and does not mark it dismissed; clearing a code with no chip writes nothing. With no code, every chip goes.
- **R62. After a reload** only chips that are not standing come back. After a remount inside one page the standing ones stay too.
- **R63. A full storage** never stops a chip from being drawn.
- **R64. What a chip offers** comes from `failures.ts`: its own action, a copy button, or neither. While an action runs its button says "Working…" and cannot be pressed.
- **R65. A chip that did not change is not drawn again.** One chip coming, going or changing touches its own row. So a "Copied" label, an opened Details and a press in progress on another chip survive (today the whole list is rebuilt).
- **R66. Technical detail stays behind Details** (D5). The two lines in sight are the message and the remedy. The one exception is the list of broken choices, whose remedy introduces it.

### A second window, and an older server (`refusal-panel.ts`)

- **R67. `showRefusal`** opens the rail without changing the reviewer's own choice, and shows the panel: "This review is open in another window, so this one is read-only.", with the server's reason behind Details and "Review here instead". For `refusedBy: "contract"` it is "This page is read-only", the reason in sight and no button. With `tried`, Details is open.
- **R68. `markRefusalPending`** says "Moving the review here…" and turns the button off until the next show or hide.
- **R69. `hideRefusal`** puts the rail back as the reviewer keeps it. Dismissing the panel hides it and remembers it.
- **R70. `nudgeRefusal`** gives false in a window that is not refused. Otherwise the panel comes back, the rail opens, the panel scrolls into view and pulses once, again on each call.
- **R71. A refusal is a fact,** so it is drawn again after a mount, and can be set before one.

### What the rail believes about the agent

- **R72. The server's answer is read once,** from `unknown`. A state it does not know says nothing. A time that is not a date counts as none.
- **R73. An age is worked out when it is drawn,** never taken from the answer.
- **R74. "Nobody is listening" needs three quiet minutes** (D4). When the server says nobody is listening, but the agent's last sign (`monitor_at` or `activity_at`) is under 3 minutes old, the rail says when it was last heard and treats the wait as one with someone listening. With no sign at all the server is believed at once.

### Toasts (`toast-stack.ts`, `toast-screen.ts`)

- **R75. Newest on top, three at most.** The rest are "+N more" and have no clock until they are in sight. A key is shown once for the life of the rail; a second time gives null.
- **R76. How long.** A sticky toast stays. Any other goes 10 seconds after the first frame that drew it (D3). Hover stops the clock, and leaving starts it over.
- **R77. How it goes, and what the caller hears.** The X, Escape, a press and a swipe say `user`; the clock says `timeout`; `dismissToast(id, "replaced")` says `replaced`. A press also runs `onOpen`. A listener that throws changes nothing.
- **R78. A swipe** to the right goes when it passed the smaller of 40% of the toast and 120 px, or 24 px at 0.5 px per ms. Speed is read over at least 12 ms, from the events' own times (D7). Any other drag springs back, and never opens the toast. A mostly vertical one is left to the page.
- **R79. What a toast never does:** take the focus, listen on the page, move the page, or cover it once it has begun to leave.
- **R80. A standing toast is never moved** when another arrives or goes, so its arrival does not play again.
- **R81. After a remount** the toasts are drawn again with fresh clocks.

### Opening, collapsing, hiding

- **R82. `collapse(next)`** opens or collapses the rail and remembers it. The change is done when the call returns. Rail and pill are never on screen together.
- **R83. The move** between them takes 300 ms and is skipped for reduced motion. What moves is a copy, which holds the frame and only the cards that fit in the pane from its top. It has no id, no role and no pointer events. It is gone at the end, on the next change, and on unmount.
- **R84. Presenting** hides everything Lahe draws, takes the focus out of the rail, closes what hangs open, is remembered per review, and tears nothing down. The same value twice does nothing.
- **R85. Collapse and present listeners** hear each call of `setCollapsed` and each real change of presenting. `applyRailState` and a refusal open the rail without writing the preference.
- **R86. `railState()`** gives collapsed, tab, the open pane's scroll and the focused card. `applyRailState` puts each one back that it knows, focuses the card and brings it into view.
- **R87. `focusFirstControl`** focuses the first shown control of the open pane, skipping the pane's head, else the first in the rail. `releaseFocus` blurs whatever in the rail has it.

### Width, and the pill's place

- **R88. The width** is between 280 px and the smaller of 70% of the window and the window less 48 px; 280 wins. Untouched, it is `clamp(320px, 26vw, 392px)`. The choice is kept unclamped by later windows and clamped when drawn.
- **R89. The grip:** drag; arrows by 16 px, left is wider; Home and End; Escape during a drag puts the old width back; two presses within 400 ms, by the events' own times, reset it (D7). A drag writes the preference once, at its end.
- **R90. The allowance** (`--lahe-rail-allowance`) on the surface host is the rail's width plus 16 px, written when it changes.
- **R91. The pill** can be dragged. It is kept as a corner and two offsets, always at least 8 px inside the window, and put right when the window changes. A drag never opens the rail. A press does.

### What hangs from the head (`popover.ts` and the five pieces)

- **R92. One thing at a time.** Opening the menu, the shortcuts, the PDF tray, the style list, a filter or a card's menu closes any other.
- **R93. Each closes** on its own button, Escape, a press anywhere outside it, collapsing, presenting and unmounting. Escape gives the focus back to its button; a press outside does not. While nothing is open Lahe listens for none of this on the page.
- **R94. The menu:** Export review (Copy review to clipboard, Export review to file), View (Collapse all threads, Expand all threads, Hide chat bar for presenting), Keyboard shortcuts. The keys are as today: arrows, Home, End, left and right for the groups, Tab closes. Leaving a group closes it after 300 ms, unless the pointer is on it by then.
- **R95. The PDF tray** runs the `pdf` action. It is off in a read-only window. The shortcuts panel shows the send key and changes it, which repaints every Send button's tip.
- **R96. The style list** draws a `PanelView` and decides nothing. Rows are kept by id, so the arrows keep the focus while they preview. A color is checked again before it reaches a style. Closing it after a removed style was shown calls `dismiss`.

### Ending a review (`end-panel.ts`)

- **R97. `promptEndReview`** opens the rail, says what is unfinished, and focuses "Keep reviewing". A second call while it is up gives the same promise. "End review" runs `run`, turns both buttons off and says "Ending…". Escape, "Keep reviewing" and an unmount answer `{ confirmed: false, result: null }`.
- **R98. After it,** the panel shows the result's message and only "Close". A failure keeps "End review" as well, and its `detail` goes behind Details (D6). When `run` itself fails, the panel says the same sentence, with the error behind Details.

### Living in the page

- **R99. One host.** The rail mounts in its own closed root inside Lahe's surface, fences its typing keys, and adds nothing else to the page.
- **R100. The page replaces its body.** `index.js` 2019 puts the same host back. Nothing is unmounted. Cards, boxes, their words and the caret position are the same objects. The browser drops the focus and sets the pane's scroll to 0 (proved). That is today's behavior and stays; section 14 carries it to B12.
- **R101. Unmount and mount.** `unmount` stops every timer, observer and listener of the rail and keeps its facts. `mount` draws them all again: cards with their attached nodes, chips, toasts, refusal, width, pill, filter, search, tab, badges. A second `mount` in a row does nothing.
- **R102. The scheme** is the page's. `refreshScheme` reads it again, writes it on the rail's host, and closes what hangs open. No other node is written, so a theme change never touches a box.
- **R103. `ensureStyleSheet(key, css)`** puts one sheet per key in the rail's root, again after a mount.

### Cost, counted

`N` is cards. Counts are page calls or store calls, never time.

- **R104.** Drawing one unchanged card: no write and no page query, whatever `N` is. It asks the refusal source once (today up to four times), and nothing else of the store beyond R55.
- **R105.** A refresh of `N` unchanged cards in one batch: no DOM write and no `querySelectorAll`, and at most one `pendingEvents`.
- **R106.** A keystroke in a box draws one card and reads and writes nothing of another.
- **R107.** A changed status, answer or 30-second tick visits only the cards that wait on the agent, not the done ones.
- **R108.** Folding a whole tab writes storage once.
- **R109.** The copy of R83 holds at most the cards that fit, whatever `N` is.
- **R110.** Finding the focused card climbs from the focused element. It does not look at each card.
- **R111.** A choice's words come from one live list of the page's choice groups, not a search of the page per card.
- **R112.** While a search is typed, a changed card is matched alone. Typing in the search reads each card's words once.

### The words that change

- **R113. Nothing has failed yet.** While the status is "kept unconfirmed", or none, the hover text is "Kept in this browser. It is stored the moment the helper confirms it." It never says that the helper is not answering.
- **R114. A standing failure speaks for itself.** While the status is "kept locally" and a standing failure stands (the connection, the address, the copy of the page, the content policy, an older server), or this window is refused, the dot's tip is that failure's own message, and nothing under it. A refusal comes first, then the newest failure. The refusal counts from `showRefusal` to `hideRefusal`, because `index.js` clears its chip when it shows the panel.
- **R115. No answer is not "down".** With the status "kept locally" and no standing failure, the tip is the message of `HELPER_UNREACHABLE`: "Lahe isn't answering. Your work is kept in this browser and will send when it's back."
- **R116. "In the helper's log on disk"** is said only while the status is Stored.
- **R117. While the page reloads** the hover text is "Page updated. Reloading, your comments and edits come with it."
- **R118. Last heard.** Under R74 the line reads "agent last heard from {age} ago", the tip "Agent last heard from {age} ago. It may be busy.", and the dot is the ring of "not listening". It is not loud and copies nothing.

## 3. Callers

Found by a script over `src/`, `test/` and `scripts/` with comments left out, then read one by one. The rail object has 150 members today and the module 75.

| Caller | Reads | Change in this slice |
| --- | --- | --- |
| `index.js` 431 | `createRail({ store, reviewId, present })`. `store` is the whole review's store, not the page's | none |
| `index.js` 440, 616 to 636, 1308, 2035 | `mount`, `tabBody("active"/"done")`, `unmount` then `mount` | none |
| `index.js` 560, 706, 738, 784, 789, 900, 963 | `failures.add(failure)`, `failures.clear(code)` | none |
| `index.js` 697, 718, 735, 870, 899, 1203 | `showRefusal({ reason, refusedBy })` or `({ reason, tried: true })`, `hideRefusal`, `markRefusalPending`, `nudgeRefusal` | none |
| `index.js` 717, 734, 758, 767, 792, 807, 859, 863 | `setPdfEnabled`, `setStatusLine(state)`, `setAgentLiveness(object)`, `setLimitNote(text or null)`, `refreshCard(id)`, `setRefusalSource(fn)` | none |
| `index.js` 869 to 938, 1241 | `onAction` with `takeover`, `copy`, `pdf`, `export`, `hold-release`, `end` | none |
| `index.js` 1246 | `promptEndReview({ unanswered, drafts, run })`; `run` gives `{ ok, message, ... }` | 1253: `{ ok: false, message: words.FAILED, detail: result.reason }` (D6) |
| `index.js` 957 | `activeElementInfo()`: `tag`, `isCardInput`. Called while editing | none |
| `index.js` 986, 1014, 1060, 1064, 1128 to 1153, 1192, 1449, 1867 | `isCollapsed`, `isPresenting`, `applyRailState(state)`, `onSendKey`, `onPresent`, `releaseFocus`, `collapse(bool)`, `focusFirstControl`, `focusedControl`, `setPresenting(bool)`, `onCardClose`, `onCardActivate` | none |
| `index.js` 1285, 1337, 1420, 1428, 1458, 1476, 1517, 1747, 1797 | `selectTab`, `setActiveFilter("edits")`, `upsertCard(item)`, `removeCard`, `setCardNotice(id, text)`, `setCardState(id, "handled")` | none |
| `index.js` 1543 to 1615, 2070, 2461 | `setStyleAvailable(bool)`, `setStyleView(PanelView)`, `onStylePanel({ open, pick, back, dismiss, ask })`, `refreshScheme`, `stylePanelInfo` | none |
| `replay.js`, as `cards` | `setCardNotice`, `setCardBadge(id, failure)` with an object as `detail`, `clearCardBadge(id, code)`, `cardNode`; after B5 also `cardBadges(id)` | none |
| `tab_active.js` | `ensureStyleSheet`, `batchCards`, `upsertCard`, `setCardState`, `attachCardNode`, `detachCardNode`, `releaseCard(id, "active")`, `nudgeRefusal`, `collapse`, `isCollapsed`, `geometry`, `failures.add`; the module's `fillTurn`, `setTurnTime`, `choiceAnswerText(item, doc)`, `TAB`, `shared` | none |
| `tab_done.js` | the same card calls and `prependCardNode`, `attachCardContinuation`, `setAgentMessage(id, reply or null)`, `setTabNewCount`, `onTabSelect`, `onCollapse`, `onCardCollapse`, `currentTab`, `paneForItem`, `getCard(id).pane`, `isCardCollapsed`, `setCardCollapsed(id, false)`, `revealCard`, `selectTab`, `showToast`, `dismissToast(id, "replaced")`, `toastInfo().toasts[].key`; the module's `runSummary`, `captionTimeLabel`, `CHEVRON_ICON`, the three card marks, `TABS`, `TOAST_MAX`, `isTypingKey`, `setLocked`, `paintSendButton`, `paintSendForField` | none |
| `tab_edits.js` | `batchCards`, `upsertCard`, `attachCardNode`; the module's `runSummary`, `shared` | none |
| `sync.js` | only `overlay.STATUS` and `overlay.LIMIT_SEPARATE_STORAGE_NO_HELPER`. It never sees the rail | none |
| `comments.js`, `editing.js` | nothing of the rail. They read `--lahe-rail-allowance` off the surface host | none |
| `zoom.js` | nothing of the rail. `index.js` hands it `railOpen` | its token copy goes (section 10) |
| `conflict-toast.ts` | `showToast`, `dismissToast`, `collapse`, `selectTab`, `paneForItem`, `revealCard`, `setCardCollapsed`, `cardNode` | one import |
| `choices.ts`, `export.ts` | `failures.add`, `failures.clear` | none |
| the browser specs (107 name the rail), 19 unit suites, three fixture boots | the members above and the self-reports | section 8 |

### Arguments that surprised

- `tabBody` is asked before the tabs exist, and with `null` as the answer when there is no document. The tabs then keep a null host.
- `upsertCard` gets a **copy** of the record each time. Two equal records are never the same object, so "unchanged" is decided on what is drawn, not on identity.
- `setCardState` is called straight after `upsertCard` for each row by both tabs, naming the state the card already has.
- `setAgentMessage` gets `files` straight from a reply. Entries can be anything; only non-empty text is shown.
- The rail's store is the whole review's, so `heldCount` includes items of other pages of a folder review. That is right: they are held too.
- `showRefusal` can come before `mount`.
- `getCard(id)` is read by the tabs only for `pane`. Specs and unit suites also read `state`, `badges`, `agentMessage` and `notice`. `CardFacts` holds those and the record, and nothing else of the old card object.

### What B7 to B11 may rely on

They convert at the same time as, or after, this slice.

| Slice | May rely on |
| --- | --- |
| all | `Rail` in `rail-types.ts`, fixed when B6a merges. B6b and B6c do not change it. If one must, it tells the orchestrator first |
| B7, B8 | `fillTurn`, `setTurnTime`, `runSummary`, `choiceAnswerText`, `captionTimeLabel`, `CHEVRON_ICON` and the names in `rail-names.ts`, imported from their `.ts` files after B6a. A refresh of unchanged cards is nearly free after B6c, so they need no memory of their own for calls to the rail. `overlay.shared` stays for the standalone Active tab of six specs; B7 drops the tab and `shared` with it |
| B7 (zoom) | `RAIL_TOKENS` and `RAIL_TOKENS_DARK` from `rail-theme.ts` |
| B8 | a toast's clock starts when it is first seen (R76), so `onGone("timeout")` now means that it was on screen |
| B9 | `STATUS`, `LIMIT_SEPARATE_STORAGE_NO_HELPER` from `rail-names.ts` and `status-words.ts` |
| B10 | the allowance property, and the tokens |
| B11 | `activeElementInfo` through `index.js` |

### Names that go

No reader anywhere, by the script:

- **On the rail:** `FILTERS`, `openFilterPopover`, `closeFilterPopover`, `AGENT_STATE`, `LIMIT_SEPARATE_STORAGE_NO_HELPER`, `SHEET_ATTR`, `setReview`, `activateCard`, `toggleCardCollapsed`, `onWidth`, `DOCUMENT_STYLE`, `closeStylePanel`, `toggleStylePanel`, `cancelEndReview`, `clickEnd`, `openToast`, `clearToasts`, `TOAST_MS`, `TOAST_MAX`, `TOAST_OUT_MS`, `TOAST_GONE`.
- **On the module:** `FOLD_ALL`, `CARD_COLLAPSED_ATTR`, `DOT_WORDS`, `HELPER_RESTART_MESSAGE`, `isLocked`, `isBlankStartDraft`, `FILTERS`, `FILTER_LABEL`, `FILTER_EMPTY`, `HAND_EDIT_ATTR`, `SEARCH_PLACEHOLDER`, `searchEmptyText`, `AGENT_STATE`, `TOAST_MS`, `TOAST_OUT_MS`, `SWIPE_VELOCITY_WINDOW_MS`, `TOAST_SWIPE_FRACTION`, `SHEET_ATTR`, `RAIL_MAX_FRACTION`, `RAIL_MAX_MARGIN`, `RAIL_EDGE_GAP`, `RAIL_KEY_STEP`, `RAIL_GRIP_LABEL`, `OVERLAY_ROOT_ID`, `failureFor`.

`setReview` matters most: the review of a rail never changes, so everything that reads "again, for the new review" goes with it. So does the branch of `mount` for a rail that is already up. `clipAtWord`, `COLLAPSED_LINE_MAX`, `isUnchangedDraft`, `isQuietDraft` and the swipe numbers named in section 10 stay, for their tests.

## 4. Cost and limits

### What each hot operation costs

Two sources, both Chromium on a Linux machine. **Rail alone:** 400 cards, 50 of them open. **Real page:** `large-review.html`, over 10,000 elements, 41 open and 320 done records, the whole boot. Counts are exact. Milliseconds are one run each and only show the size.

| Operation | Now | What grows | New |
| --- | --- | --- | --- |
| Draw one unchanged card | 353 attribute reads, 52 writes and inserts, 5 queries; 90 reads at 100 cards | `N`: the place is searched from the top | no write, no query (R104) |
| Refresh every card, unchanged | **130,197** attribute reads, 24,022 writes and inserts, 89 ms; 9,035 reads at 100 cards | **`N` squared** | no write (R105). Fixed |
| A key in a comment box | 2 card draws, 3,692 attribute reads, 23 queries on the real page | `N`, twice | the box's own card (R106) |
| A key in an edit | 24,072 attribute reads, most of them replay's quiet pass (B5's); 2 card draws are the rail's | `N`, twice | the same, less the rail's share |
| The agent's answer changed (every 15 s with a monitor), or the 30 s tick | 117 attribute writes, 409 text writes, 103 storage reads | `N` | cards that wait only (R107) |
| The same, Hold on, 50 queued | 103 copies of the queue, 150 record reads, 506 storage reads | open cards times queue | 1 and 50 (R55) |
| Commit an edit, real page | 642 `upsertCard`, 640 `setCardState`, 640 `setAgentMessage`; 27,555 text writes, 274,752 attribute reads; 309 ms | `N` squared in the rail, `N` in the Done tab | see below |
| Hover a card | one box read | nothing | the same |
| Click a card | 8 attribute reads | nothing | the same |
| Collapse or open the rail | the whole rail is copied: 14,803 nodes on the real page | `N` | what fits (R109). Fixed |
| Fold every Done card | 349 storage writes of the whole preferences, 55 ms | **`N` squared** in bytes | 1 (R108). Fixed |
| Each refresh, Send buttons | 2 searches, of the whole rail and the whole surface | `N` | none (R59). Closes the open item `PERFORMANCE.md` names |
| Search typed, one card changes | every card's words read again | `N` | that card (R112) |
| A choice card drawn | a search of the page by selector | the page, per choice card | one live list (R111) |
| Active pane empty, page with no block | a walk of the page each refresh | the page | only while Active is empty (R43) |

**The commit, tried.** A throwaway rail that skips calls which change nothing took the same commit from 309 ms to 144 ms, from 27,555 text writes to 666, and from 274,752 attribute reads to 55,450. What is left is the Done tab reading every record and rebuilding every thread (B8's) and the highlights (section 14). So this slice alone does not bring a commit under 50 ms. It takes away the rail's part.

### What still grows, left as it is

- **Layout of a long pane.** Opening the rail, opening Done and each step of a width drag lay out every card. With 350 cards one width step took 33 to 35 ms on a quiet machine, and long tasks of 57 to 247 ms were seen while other work ran. No rule about writes fixes that. `content-visibility: auto` on the cards took the step to 6 ms, but it clips what hangs out of a card (the chip's menu, the tips). Open question 1.
- **The folded list in the preferences** keeps the ids of cards that are gone, and is written whole at each fold. The bucket is B2's.
- **Search typed in the box** reads every card of the pane, once per key.

### Every limit, and what a slow machine does to it

| Limit | What it does | On a machine that is slow, not broken | Verdict |
| --- | --- | --- | --- |
| `TOAST_MS` 10 s | how long a toast stays | it runs from the call. A page frozen or hidden for 10 s takes a toast away that nobody saw | keep the value, start at the first frame (R76, D3) |
| `TOAST_OUT_MS` 120, `TOAST_SPRING_MS` 160 | the fade and the spring | the node goes late. It takes no clicks from the start | keep |
| `GRIP_DOUBLE_MS` 400 | two presses reset the width | measured when the handler runs. Two quick presses can look slow, and two slow ones, delivered together, reset a width nobody wanted to lose | use the events' own times (D7) |
| `SWIPE_VELOCITY_WINDOW_MS` 12 | the speed of a swipe | the same: moves delivered in a bunch read as a throw | use the events' own times (D7) |
| `MENU_LEAVE_GRACE_MS` 300 | leaving a menu group | can fire before the pointer's return was handled | ask where the pointer is, then close (R94) |
| `AGENT_AGE_TICK_MS` 30 s | draws the ages again | late. Each tick works the age out anew | keep |
| `QUIET_MS` 30 s | the line begins to speak | not a failure, only news | keep |
| `NO_AGENT_LOUD_MS` 2 min | "nobody has picked up", loud | the server calls the agent gone when its heartbeat is 45 s old. A Mac at a load of 90 can do that to a working agent, and the rail then offers a second agent | R74, D4 |
| `STALE_MS` 10 min | "nothing has come back", loud | true words: nothing has | keep |
| `NUDGE_MS` 950, `MORPH_MS` 300 | two animations | late or skipped. The state changed at once | keep; the copy of the morph goes on unmount too (R83) |
| Two frames (`requestAnimationFrame`): the passage, the nudge | measure or paint after layout | late | keep; one frame for all passages (R14) |
| The buttons "Working…" and "Moving the review here…" | wait for an action | no limit in the rail. They end when the action does; `sync.js` gives a request up after 30 s | keep |
| 50 kept notices; 3 toasts | counts, not times | not affected | keep |

The rail has no retry, no debounce and no poll. Nothing it starts is thrown away and started over.

## 5. Every sentence about the connection, the window and the agent

"Slow" means that everything is up and only late. Rows marked **proved** were made to appear in a browser.

| What the rail says today | What triggers it | Can slowness alone? | What the new rail says |
| --- | --- | --- | --- |
| Hover: "The helper is not answering right now, so your work is being kept in this browser until it is." | any status but Stored, also before the first answer and while the page reloads (**proved**) | **yes**, on every slow first answer. Nothing has failed | R113, R117 |
| Hover: "...stored in this browser and in the helper's log on disk." | always, also when nothing reached the server (**proved**) | **yes** | only while Stored (R116) |
| Dot: "The Lahe program is down, so the page may stop working. Please ask an agent to restart Lahe." | the status "kept locally" with no refusal by address, token or policy | **yes**, after 10 s with no answer | "Lahe isn't answering. Your work is kept in this browser and will send when it's back." (R114, R115) |
| the same | **the window that loses the review to another one** (**proved** with a real server). `sync.js` 3658 raises the refusal, a raised failure makes the status "kept locally", and only the next answered poll takes it back. For the losing window, which nobody is looking at, that took **22 seconds**; focused, 54 ms | no slowness needed: Lahe was up and answering | "This review is open in another window, so this one is read-only." (R114) |
| the same | **an older server**, while the status is "kept locally" (**proved** with the status set by hand) | no slowness needed | that failure's own message (R114) |
| The dot copies "The Lahe helper on my computer is down... Please restart it by running: lahe serve" | the same three | **yes** | "Lahe isn't answering my review page, so it cannot save my comments. Please check it with: lahe status. If it is not running, start it with: lahe serve". For another standing failure its own detail; for a second window nothing is copied |
| Chip: "Lahe isn't answering..." | 10 s with no answer, `sync.js` | yes, and it is true | unchanged |
| Chip: "Lahe doesn't know this page's address" | health says so for 5 s | only if the server says it. The rail repeats it | unchanged. The rule is B9's |
| Chip: "Lahe won't accept work from this copy of the page" | a 401 or 403, or a request turned away twice | not by time | unchanged; B9's |
| Panel and chip: "This review is open in another window, so this one is read-only." | the server or the browser's lock refused this window | a goodbye that arrives late after a reload can, for a moment. PR #124 and B2 made that rarer | unchanged. The panel stays quiet about restarts, and goes by itself when the claim is granted |
| Placeholder: "Open in another window" | the same | the same | unchanged (B4's) |
| "The review is still open in another window." | `index.js` 898, when a takeover gives no reason | hardly: `sync.js` gives "the helper could not be reached" | unchanged; section 14 carries the answer's shape to B9 |
| "No agent listening. Your edits are saved in the browser but not in your files." | the server says nobody holds the feed: the heartbeat is over 45 s old and no `lahe` command ran for 10 minutes | **yes** | R74, R118 while the last sign is under 3 minutes old. Then as today |
| "Nobody has picked this up, 2m", the banner, the amber cards, the toast "Comments waiting" | the same, with a comment 2 minutes old (**proved** with a heartbeat 50 s old) | **yes**. The worst one: it asks for a second agent on work the first one has | the same |
| "No agent has this review open." (hover) | the same | **yes** | left out under R118 |
| "No response, 12m... check your agent isn't stuck" | 10 minutes with no reply and no sign | the words are true | unchanged |
| "Agent is working, 5m" | a sign in the last 10 minutes | true | unchanged |
| "The helper is answering this page..." (hover) | Stored | stands for up to 10 s of a gap, the grace `sync.js` gives on purpose | unchanged |
| "Stored" | nothing queued and the server heard from. It also stands while new words are on their way (`sync.js` 1649) | **yes**, for as long as an answer takes | unchanged here. Section 14 carries it to B9 |
| "Ask your agent to install pandoc to get the correct styles" | the page's meta tag. `markdown.js` 559 writes it whenever pandoc gave nothing, also when it was only too slow | **yes** | unchanged: the page does not say why. Section 14 carries it to SV4 |
| "A second window in a separate browser profile cannot be detected." | "kept locally", and `sync.js` gave the note | yes, and it is true | unchanged |
| "Page updated. Reloading..." | the server drew the page again | no | unchanged |

"Not registered" and "not available" are words of neither the rail nor the tabs. The nearest are the address chip above, and in the style list "is no longer installed", which a restarting server can cause (B2's board row).

### Raw technical lines

| Where | Today | New |
| --- | --- | --- |
| `COPY_FAILED`, `EXPORT_FAILED`, `STORAGE_QUOTA` chips | the browser's error as a third line | behind Details (D5) |
| `REPLY_LINE_MALFORMED` | file, line number and parse error in sight | behind Details; Copy for your agent stays |
| `HELPER_CONTRACT_OLDER` | "the helper reports service contract 1; this page needs 2" (**proved**) | behind Details |
| `CHOICE_GROUP_INERT` | one line per broken choice | in sight: its remedy says "Each one and the reason:" |
| The end panel | "The review was not ended: the helper accepted the connection and did not answer within 30000ms", or "Failed to fetch" | "The review was not ended. Your work is kept in this browser. Try again in a moment.", the reason behind Details (D6) |
| A badge with no message | its code | unchanged: no failure lacks a message |

## 6. Old unit tests, accounted for

Listed by a script that finds each `test(` line in the 19 suites that load the rail. A case in a loop counts once.

| Old file | Cases | Move | Stay | Moving lines |
| --- | --- | --- | --- | --- |
| `active_filter` | 9 | 9 | 0 | 60, 65, 74, 82, 90, 112, 124, 147, 157 |
| `agent_liveness` | 32 | 8 | 24 | 626, 653, 677, 714, 738, 756, 867, 917 |
| `card_collapse` | 11 | 7 | 4 | 67, 99, 113, 188, 202, 235, 254 |
| `done_tab_replies` | 59 | 4 | 55 | 1005, 1021, 1031, 1044 |
| `end_review` | 16 | 6 | 10 | 64, 75, 82, 94, 104, 111 |
| `flow_fix_g2` | 7 | 1 | 6 | 152 |
| `hold_toggle` | 14 | 9 | 5 | 204, 216, 234, 246, 259, 270, 288, 314, 332 |
| `page_messages` | 31 | 0 | 31 | |
| `present_mode` | 3 | 3 | 0 | 36, 64, 83 |
| `rail_preferences` | 2 | 2 | 0 | 28, 67 |
| `rail_reload_state` | 7 | 3 | 4 | 108, 121, 137 |
| `rail_run_cards` | 16 | 11 | 5 | 33, 50, 63, 74, 86, 92, 108, 114, 123, 132, 199 |
| `rail_width` | 5 | 5 | 0 | 41, 63, 71, 77, 98 |
| `rebuild_not_the_agents_job` | 32 | 1 | 31 | 519 |
| `reply_seen` | 15 | 0 | 15 | |
| `reply_toast` | 34 | 5 | 29 | 614, 626, 632, 651, 681 |
| `storage_quota_typing` | 9 | 1 | 8 | 361 |
| `sync_client` | 23 | 4 | 19 | 216, 228, 254, 413 |
| `unanswered_prominence` | 18 | 17 | 1 | all but 289 |
| **Total** | **343** | **96** | **247** | dropped: **0** |

"Moves" means rewritten in TypeScript with the same outcome. "Stays" means that the case tests the Done tab, sync or the server, and only uses the rail. Those run on through the forwarder, and are how each part shows that its callers still work.

| Moving cases | New file | Part | Covers |
| --- | --- | --- | --- |
| `active_filter` 60, 65, 74 | `card-place.test.ts` | a | R1, R10 |
| 147 | `pane-search.test.ts` | b | R41 |
| 82, 90, 112, 124, 157 | `rail.test.ts` | c | R1, R36, R40, R41 |
| `agent_liveness` 626, 653, 677, 714, 738, 756, 917 | `status-words.test.ts` | a | R47, R48, R72, R73, R116 |
| 867 | `rail.test.ts` | c | R46 |
| `card_collapse` 67, 99, 113; `rail_run_cards` 114, 123, 132; `flow_fix_g2` 152 | `card-words.test.ts` | a | R12, R34, R43 |
| `card_collapse` 188 | `time-words.test.ts` | a | R19 |
| 202, 235, 254 | `card-list.test.ts` | c | R35 |
| `rail_run_cards` 33 to 108, 199 | `run-summary.test.ts` | a | R34 |
| `done_tab_replies` 1005 to 1044 | `card-list.test.ts` | c | R26 |
| `end_review`, six | `end-review-words.test.ts` | a | R97 |
| `hold_toggle`, nine | `held-queue.test.ts`, `card-list.test.ts` | c | R9, R11, R50, R55 to R58 |
| `present_mode`, `rail_preferences` | `rail-memory.test.ts`, `rail.test.ts` | c | R82, R84 |
| `rail_reload_state`, three | `rail.test.ts` | c | R86 |
| `rail_width` 41, 63, 71 | `rail-width.test.ts` | a | R88 |
| 77, 98 | `rail.test.ts` | c | R24, R88 |
| `rebuild_not_the_agents_job` 519 | `card-wait.test.ts` | a | R50 |
| `reply_toast`, five | `toast-swipe.test.ts` | a | R78 |
| `storage_quota_typing` 361; `sync_client` 216, 228, 413 | `failure-list.test.ts` | b | R60 to R63 |
| `sync_client` 254 | `card-view.test.ts` | c | R16 |
| `unanswered_prominence` 78, 103, 123, 149, 165, 195, 230, 316, 337, 364 | `card-wait.test.ts`, `status-words.test.ts` | a | R48 to R51 |
| 253 | `clipboard.test.ts`, `rail.test.ts` | b, c | R49 |
| 443 to 524 | `overdue-notice.test.ts` | c | R52 |

Two old outcomes change and are rewritten, not carried word for word. `agent_liveness` 677 expects "helper is not answering right now" for a status that is not Stored; B6a carries it as it is, and B6c changes it with the words (R113 to R116). `unanswered_prominence` 123 keeps its outcome, and gains the twin with a recent sign (R74). `agent_liveness` 306, 328 and 355 stay, since they test the server's answer; their rail half is repeated in `status-words.test.ts`.

Until B6c a moved case that needs `createRail` stays in its old file. The builder of each part moves only that part's rows, and lists the suites that end up empty for removal: `active_filter`, `present_mode`, `rail_preferences`, `rail_width`.

## 7. Deliberate differences

| # | Old | New | Why | Test | Noticed? |
| --- | --- | --- | --- | --- | --- |
| D1 | The window that lost the review, and one with an older server, said that Lahe is down | The dot says what is really wrong | It was false. Section 5 has the run | `status-words.test.ts`, `rail_second_window` | **yes**, a person |
| D2 | After 10 s with no answer: "The Lahe program is down... restart Lahe", also in the copied message | "Lahe isn't answering", and a message that asks to check first | A loaded machine is late, not down | `status-words.test.ts`, `rail_status` | **yes**, a person; an agent that gets the message pasted |
| D3 | A toast's 10 s ran from the call | They run from the first frame that drew it | It went unseen on a frozen page or in a hidden tab | `toast-stack.test.ts`, `reply_toast` | **yes**, a person who comes back to the tab |
| D4 | "Nobody has picked this up" 45 s after a heartbeat | Only after three quiet minutes | It asked for a second agent while the first one worked | `status-words.test.ts`, `rail_agent_liveness` | **yes**, a person: when an agent really stops, the alarm comes up to 3 minutes after its last sign |
| D5 | Five kinds of chip showed the raw error | It is behind Details | The first two lines say what happened and what to do | `rail_chips` | **yes**, a person |
| D6 | "The review was not ended: " and a raw error | A sentence, the error behind Details | the same | `end_review` | **yes**, a person |
| D7 | Double press and swipe speed used the time a handler ran | The time of the event | Both misread on a busy machine | `toast-swipe.test.ts`, `rail_resize` | no, on a quiet machine |
| D8 | Before the first answer and while reloading, the hover said the helper is not answering; the log on disk was always named | R113, R116, R117 | False | `status-words.test.ts` | **yes**, a person who hovers |
| D9 | A card held by focus could leave its neighbors in the wrong order | They are in order | 84 of 100 random runs with a held card ended differently from a plain sort at some step | `pane-order.test.ts` | hardly |
| D10 | The whole foot list of chips was rebuilt on each change | One row | A press or a "Copied" was lost | `rail_chips` | no |
| D11 | The moving copy held every card | Only those that fit | 14,803 nodes per move. The picture is the same | `rail_design`, section 9 | no |
| D12 | Folding a tab wrote the preferences once per card | Once | `N` squared | `card-list.test.ts` | no |
| D13 | A preference changed before `mount` forgot the pill's corner | It is kept | The corner was read only by `mount` | `rail-memory.test.ts` | hardly |
| D14 | Only some of the hanging pieces closed the others; a new scheme closed two of them | R92, R102 | One rule | `rail_menu`, `style_switcher` | hardly |
| D15 | A long passage in a tab drawn while hidden was not a button until a hover or the next refresh | It is, once the tab shows | Keyboard reviewers could not open it | `quote_expand` | hardly |
| D16 | Each refresh searched the rail and the surface for Send buttons | Only when what they say changed | `PERFORMANCE.md` | `large_review` | no |
| D17 | The names of section 3 | Gone | No reader | the bridge test | no |

A change in looks is not part of this slice. D5 moves lines into a control that already exists.

## 8. Fixed behavior tests, and the browser specs to run

No case is edited except these, and each part says so in its report:

| Spec | Line | Change | Part |
| --- | --- | --- | --- |
| `rail_status` | 110 | the tip's words (D2). The next check, that the copied text names `lahe serve`, stays | c |
| `rail_chips` | 134, 135 | `COPY_FAILED` now has Details that hold "the clipboard refused" (D5) | b |
| `large_review` | 197 to 202 | the count of rail-wide Send paints replaces a function on `LAHE.highlight`, which TypeScript no longer calls through. It counts searches for `[data-lahe-send]` on the prototypes instead. The limit goes from 12 to 0 | c |

Run by name, in Chromium, with no other browser run open. A script checked that each exists. Split each list over at most two commands at once.

**Every part:** `bundle_registration`, `rail_design`, `rail_focus`, `rail_menu`, `rail_chips`, `rail_status`, `rail_agent_liveness`, `card_collapse`, `reply_toast`, `large_review`, `typing_cost`, `cp1_walk`, `ac3_walk`.

**B6a also:** `zoom_viewer`, `edits_tab`, `free_writing_flow_fix_rail`, `free_writing_empty`, `conflict_toast`, `choice_buttons`, `agent_replies`.

**B6b also:** `active_filter`, `active_filter_press_survives_blur`, `style_switcher`, `style_switcher_keep`, `pdf_button`, `end_review`, `rail_resize`, `rail_pill_move`, `rail_second_window`, `takeover_walk`, `board_fixes_three`, `page_messages`, `copy_export`, `send_key`, `present_mode`, `page_hotkeys_fenced`.

**B6c also**, all of B6a's and B6b's, and:

- The rail: `rail_hold`, `rail_pill_count`, `rail_hotkey`, `rail_durability`, `mark_done`, `quote_expand`, `card_click_jump`, `one_reply_box`, `inline_reword`, `edits_undo_rows`, `status_truth`, `markdown_pandoc`, `choice_style`, `menubar_summary`.
- Living in the page: `living_in_the_page`, `bfcache_restore`, `reveal_deck`, `framed_boot`, `review_follows_document`, `multi_page_review`, `linked_docs_rail`, `auto_reload`, `steady_reload`, `print`.
- The connection: `helper_contract_layer`, `helper_restart_holds`, `reload_claim`, `duplicate_tab`, `csp_refusal`.
- Replay on the cards: `lost_anchor_settles`, `probable_place`, `restructured_run_stays`, `keep_mine_live_page`, `highlights_after_reload`.
- Around the rail: `selection_popover`, `selection_pill_drag`, `free_writing_host`, `cp2_mid`, `cp2_walk`, `ac1_walk`, `ac2_walk`.

New cases: `large_review` gains "a refresh of every card with nothing changed writes nothing and searches nothing", "a changed agent answer writes to no done card", "opening the rail copies only the cards that fit", and "folding a tab writes storage once". `rail_focus` gains the box of R27 through 200 mixed refreshes.

No test reads the source text of `overlay.js`. `lint_imports.test.js` 76 expects the path in a list, and the forwarder keeps it there.

## 9. The old rail against the new

The builder of each part runs this, keeps the scripts outside the repository, and writes the totals in the slice's report. The old rail is `git show c87dbcfe:src/layer/overlay.js` in the old bundle.

**Steps.** Two copies of one page, one bundle each, the same seed, a clock both share and moved by hand. Eight seeds of 1,000 steps on 60 cards, and one of 300 steps on 400. Steps, at random:

- a record made, reworded, sent, answered (handled, not handled, question), closed, reopened, deleted, refused, held;
- `upsertCard`, `setCardState`, notice, reply, badge set and cleared, alone and inside a batch;
- a refresh of every card with nothing changed;
- a node attached before, after and as a continuation, and taken off;
- focus put in a card's box, a letter typed, the caret moved, focus taken out;
- a tab, a filter, a search, a fold, fold all, collapse, present;
- the status, the agent's answer, Hold, a chip raised, dismissed and cleared, a refusal;
- the page's background dark or light, then `refreshScheme`;
- the page's body replaced; unmount and mount;
- a toast, and time moved on.

After each step, let two frames pass and compare:

| Must be equal | Except |
| --- | --- |
| the rail's tree: tags, classes, attributes, text, in order, without the moving copy | tip and hover words of R113 to R118; chip and end panel detail (D5, D6) |
| the order of the cards in each pane | from the first step that places a card while another is held by focus, until the next unmount (D9) |
| for the box in use: the same node, words, caret, focus, and the pane's scroll | |
| each listener's calls, in order | |
| what each call answered | |
| the preferences and chips in storage | how often they were written (D12); the pill's corner before a mount (D13) |
| `document.body` without Lahe's host | |
| the number of writes: the new never above the old | |

Give the new rail's agent answers no `monitor_at` or `activity_at` within 3 minutes unless the step is about D4, so D4 does not hide another difference.

**To show that it can fail,** break one rule first and see it reported: put a card before its equal instead of after; skip the notice when only the reply changed; replace a card's body on a state change.

**Pictures.** Both bundles, light and dark, 1280 by 800, device scale 2, animations off, the caret hidden, fixed times in the records. Compared pixel by pixel with `test/helpers/pixels.js`; the budget is 0.

1. Active with a draft, an open, a held, a refused, a late and a question card.
2. Done with a handled card, one closed by the reviewer, one with an earlier thread, one unread.
3. The same two folded.
4. Empty Active, on a page with text and on an empty page.
5. Filter on Edits with nothing left, and a search with nothing left.
6. The banner, loud, with its message shown.
7. The menu with each group open; the shortcuts; the PDF tray; the style list with a preview; a card's chip menu.
8. The second window's panel; the older server's; the end panel before and after.
9. Four chips, one with Details open, in the codes D5 does not touch.
10. The pill: plain, late, held, with a jewel.
11. Four toasts, rail open and collapsed.
12. The rail at 280 px and at 70% of the window.
13. The zoom button and view (B6a's token change).
14. Halfway through the move of R83, with the animation's time set by hand, from a pane scrolled to its top.

Picture 14 is the check on D11.

## 10. Module design

### Rules every module follows

- The rules of `docs/ongoing/code/README.md`: no `any`, no `as` but `as const`, no `!`, no comment but the header, named exports with explicit types, no exported `let`, a `.ts` imports only `.ts`.
- **The facts are apart from the nodes.** What a card, a chip, a toast or the status is lives in plain data. A piece of the frame gets a view and draws it. With no document there are no pieces, and everything else works (R24): `done_tab_replies`, `reply_toast` and `reply_seen` need that.
- **Every write goes through `elements.ts`,** which compares first. No module calls `setAttribute` or sets `textContent` on a node that already exists.
- **No piece knows another.** They meet in `rail.ts`. `rail.ts` holds no rule of its own: when it grows one, the rule belongs in a words, view or list module.
- The clock, the timers, the clipboard and both storages are handed in.
- Module state: `time-words.ts` keeps its two formatters; `turn.ts` counts ids. `rail.ts` holds `shared`. Nothing else.
- A function member that a caller takes off its object is declared as a property, not a method, as in B4. Lint says which.

These signatures were compiled under the repository's strict settings, with real DOM types and the real `Store`, `Highlights`, `PanelView`, `Item` and `ConflictRail`. A wrong assignment was put in once and was refused. No function bodies were compiled, so the `DOM fits` test of each part still has to be written.

### B6a: names, words, rules and styles

```ts
// rail/rail-names.ts
export declare const TAB: { readonly ACTIVE: "active"; readonly DONE: "done" };
export type TabName = (typeof TAB)[keyof typeof TAB];
export declare const TABS: readonly [typeof TAB.ACTIVE, typeof TAB.DONE];
export declare function isTabName(value: unknown): value is TabName;
export declare const FILTER: { readonly ALL: "all"; readonly COMMENTS: "comments"; readonly EDITS: "edits" };
export declare const STATUS: {
  readonly KEPT_LOCALLY: "kept_locally"; readonly KEPT_UNCONFIRMED: "kept_unconfirmed";
  readonly STORED: "stored"; readonly PAGE_RELOADING: "page_reloading";
};
export type StorageStatus = (typeof STATUS)[keyof typeof STATUS];
export declare const CARD_UNSEEN_ATTR: "data-lahe-unseen";
export declare const CARD_UNREAD_ATTR: "data-lahe-unread";
export declare const CARD_ASKING_ATTR: "data-lahe-asking";
export declare const TOAST_MAX: 3;
export declare const TOAST_GONE: { readonly USER: "user"; readonly TIMEOUT: "timeout"; readonly REPLACED: "replaced" };
export type ToastGoneReason = (typeof TOAST_GONE)[keyof typeof TOAST_GONE];
```

```ts
// rail/rail-types.ts
import type { Failure, FailureDetail } from "../../../contract/failures.ts";
import type { Item, ItemState } from "../../../contract/record.ts";
import type { StoredReply } from "../../../domain/values.ts";
import type { ActiveFilter, SendKey } from "../storage/preferences.ts";
import type { PanelView } from "./style-panel.ts";
import type { DocumentStyleId } from "./installed-styles.ts";
import type { Scheme } from "../protection/page-scheme.ts";
import type { EndCounts } from "./end-review-words.ts";
import type { CardWait } from "./card-wait.ts";
import type { StorageStatus, TAB, TABS, TabName, ToastGoneReason } from "./rail-names.ts";

export type Unsubscribe = () => void;
export interface CardHandle {
  readonly id: string;
  readonly node: HTMLElement | null;
  readonly body: HTMLElement | null;
  holdsFocus(): boolean;
}
export interface CardMessage extends StoredReply {
  readonly agent: string;
  readonly loud: boolean;
}
export interface CardFacts {
  readonly item: Item;
  readonly state: ItemState | "held";
  readonly pane: TabName;
  readonly badges: readonly Failure[];
  readonly agentMessage: CardMessage | null;
  readonly notice: string | null;
}
export interface ToastSpec {
  readonly key?: string;
  readonly label: string;
  readonly text: string;
  readonly about?: string;
  readonly sticky?: boolean;
  readonly onOpen?: () => void;
  readonly onGone?: (reason: ToastGoneReason) => void;
}
export interface ToastReport {
  readonly count: number;
  readonly more: number;
  readonly toasts: readonly { readonly id: string; readonly key: string }[];
}
export interface RefusalInfo {
  readonly reason?: string | null;
  readonly refusedBy?: string | null;
  readonly tried?: boolean;
}
export interface RailState {
  readonly collapsed: boolean;
  readonly tab: TabName;
  readonly scroll: number;
  readonly focused: string | null;
}
export interface Edges { readonly top: number; readonly right: number; readonly bottom: number; readonly left: number }
export interface RailGeometry {
  readonly railVisible: boolean;
  readonly pillVisible: boolean;
  readonly pillTitle: string;
  readonly pillCount: string;
  readonly pillJewel: string;
  readonly overlap: boolean;
  readonly rail: Edges | null;
  readonly pill: Edges | null;
}
export interface FocusReport {
  readonly isCardInput: boolean;
  readonly cardId: string | null;
  readonly tag: string | null;
  readonly selectionStart: number | null;
  readonly value: string | null;
}
export interface EndOutcome { readonly ok: boolean; readonly message: string; readonly detail?: string | null }
export interface EndAnswer { readonly confirmed: boolean; readonly result: EndOutcome | null }
export interface EndPrompt extends Partial<EndCounts> { readonly run?: () => Promise<EndOutcome> }
export interface StyleHandlers {
  readonly open?: () => unknown;
  readonly pick?: (id: DocumentStyleId) => unknown;
  readonly back?: () => unknown;
  readonly ask?: (id: DocumentStyleId) => unknown;
  readonly dismiss?: () => unknown;
}
export type RailAction = "copy" | "export" | "pdf" | "end" | "takeover" | "hold-release";
export interface Chip extends Omit<Failure, "detail" | "code"> {
  readonly code: string;
  readonly detail: FailureDetail;
  readonly count: number;
}
export interface FailureList {
  add(failure: Failure): Chip | null;
  dismiss(code: string): boolean;
  clear(code?: string | null): boolean;
  isDismissed(code: string): boolean;
  list(): readonly Chip[];
  count(): number;
}

export interface RailCards {
  upsertCard(item: Item): CardHandle;
  removeCard(id: string): boolean;
  releaseCard(id: string, tab: TabName): boolean;
  batchCards<T>(run: () => T): T;
  setCardState(id: string, state: ItemState): CardHandle | null;
  setCardNotice(id: string, text: string | null): CardHandle | null;
  setAgentMessage(id: string, reply: StoredReply | null): CardHandle | null;
  setCardBadge(id: string, failure: Failure): CardHandle | null;
  clearCardBadge(id: string, code: string): boolean;
  cardBadges(id: string): readonly Failure[];
  attachCardNode(id: string, node: HTMLElement): CardHandle | null;
  prependCardNode(id: string, node: HTMLElement): CardHandle | null;
  attachCardContinuation(id: string, node: HTMLElement): CardHandle | null;
  detachCardNode(id: string, node: HTMLElement): boolean;
  refreshCard(id: string): CardHandle | null;
  setRefusalSource(ask: ((id: string) => Failure | null) | null): void;
  getCard(id: string): CardFacts | null;
  cardNode(id: string): HTMLElement | null;
  cardBody(id: string): HTMLElement | null;
  cardIds(): readonly string[];
  countFor(tab: TabName): number;
  cardWait(id: string): CardWait;
  paneForItem(item: Item): TabName;
  holdsFocus(id: string): boolean;
  focusedCardId(): string | null;
  isCardCollapsed(id: string): boolean;
  setCardCollapsed(id: string, folded: boolean): CardHandle | null;
  setCardsCollapsed(tab: TabName, folded: boolean): readonly string[];
  collapsedCardIds(): readonly string[];
  revealCard(id: string): ActiveFilter;
}
export interface RailEvents {
  onCardActivate(run: (id: string) => void): Unsubscribe;
  onCardCollapse(run: (id: string, folded: boolean) => void): Unsubscribe;
  onCardClose(run: (id: string, action: "done") => void): Unsubscribe;
  onTabSelect(run: (tab: TabName) => void): Unsubscribe;
  onCollapse(run: (collapsed: boolean) => void): Unsubscribe;
  onPresent(run: (presenting: boolean) => void): Unsubscribe;
  onSendKey(run: (key: SendKey) => void): Unsubscribe;
  onAction(name: RailAction, run: () => unknown): Unsubscribe;
  onStylePanel(handlers: StyleHandlers): Unsubscribe;
}
export interface RailFrame {
  readonly TAB: typeof TAB;
  readonly TABS: typeof TABS;
  mount(): { readonly rootId: string; readonly headless?: true };
  unmount(): void;
  isMounted(): boolean;
  ensureStyleSheet(key: string, css: string): HTMLStyleElement | null;
  refreshScheme(): Scheme | null;
  collapse(next?: boolean): boolean;
  isCollapsed(): boolean;
  setPresenting(next?: boolean): boolean;
  isPresenting(): boolean;
  selectTab(tab: TabName | "edits"): TabName;
  currentTab(): TabName;
  tabBody(tab: TabName): HTMLElement | null;
  setTabNewCount(tab: TabName, count: number): number;
  tabNewCount(tab: TabName): number;
  setActiveFilter(filter: ActiveFilter): ActiveFilter;
  focusFirstControl(): boolean;
  focusedControl(): { readonly tag: string; readonly label: string | null; readonly inPane: boolean } | null;
  releaseFocus(): boolean;
  geometry(): RailGeometry;
  activeElementInfo(): FocusReport;
  stylePanelInfo(): unknown;
  railState(): RailState;
  applyRailState(state: Partial<RailState> | null | undefined): unknown;
}
export interface RailMessages {
  readonly failures: FailureList;
  setStatusLine(status: StorageStatus | null): StorageStatus | null;
  getStatusLine(): StorageStatus | null;
  setAgentLiveness(answer: unknown): unknown;
  setLimitNote(text: string | null): string | null;
  showRefusal(info: RefusalInfo): boolean;
  hideRefusal(): boolean;
  markRefusalPending(): boolean;
  nudgeRefusal(): boolean;
  isHeld(): boolean;
  setHeld(held: boolean): boolean;
  showToast(spec: ToastSpec): string | null;
  dismissToast(id: string, reason?: ToastGoneReason): boolean;
  toastInfo(): ToastReport;
  promptEndReview(prompt: EndPrompt): Promise<EndAnswer>;
  setPdfEnabled(enabled: boolean): boolean;
  setStyleAvailable(available: boolean): boolean;
  setStyleView(view: PanelView | null): PanelView | null;
}
export interface Rail extends RailCards, RailEvents, RailFrame, RailMessages {}
```

```ts
// rail/rail-theme.ts
export declare const RAIL_TOKENS: string;
export declare const RAIL_TOKENS_DARK: string;
export declare const RAIL_CSS: string;
```

```ts
// rail/icons.ts
export declare const EXIT_ICON_PATH: string;
export declare const STYLE_ICON_PATH: string;
export declare const PDF_ICON_PATH: string;
export declare const CHEVRON_ICON: string;
export declare const EXIT_ICON: string;
export declare const STYLE_ICON: string;
export declare const PDF_ICON: string;
export declare const FILTER_ICON: string;
```

```ts
// rail/head-words.ts
export declare const PRESENT: { readonly ACTION: "present"; readonly KEYS: "Cmd-Shift-X"; readonly LABEL: string; readonly MENU_LABEL: string };
export declare const PDF: { readonly ACTION: "pdf"; readonly TITLE: string; readonly ITEM: string; readonly REQUEST: string };
export declare const MARK_DONE: { readonly ACTION: "done"; readonly LABEL: string; readonly TIP: string; readonly CLOSED_CHIP: string };
export declare const PILL_TITLE: string;
```

```ts
// rail/end-review-words.ts
import type { Item } from "../../../contract/record.ts";

export interface EndCounts { readonly unanswered: number; readonly drafts: number }
export declare const END_REVIEW: {
  readonly LABEL: string; readonly TITLE: string; readonly ENDED_TITLE: string; readonly NOTHING_PENDING: string;
  readonly KEPT: string; readonly CONFIRM: string; readonly CANCEL: string; readonly CLOSE: string;
  readonly WORKING: string; readonly ENDED: string; readonly ENDED_WITH_LIST: string; readonly ENDED_NO_EDITS: string;
  readonly UNSENT: string; readonly FAILED: string;
};
export declare function endReviewCounts(items: readonly Item[] | null | undefined): EndCounts;
export declare function unfinishedSentence(counts: Partial<EndCounts> | null | undefined): string;
```

```ts
// rail/agent-answer.ts
import type { LivenessState } from "../../../contract/agent-liveness.ts";

export interface AgentAnswer {
  readonly state: LivenessState | null;
  readonly listening: boolean | null;
  readonly oldestUnansweredAt: number | null;
  readonly oldestUnansweredText: string | null;
  readonly oldestItem: string | null;
  readonly lastReplyAt: number | null;
  readonly lastHeardAt: number | null;
  readonly sessionId: string | null;
  readonly name: string | null;
  readonly nameFromPage: boolean;
  readonly stateDirFlagNeeded: boolean;
}
export declare function readAgentAnswer(value: unknown): AgentAnswer | null;
```

```ts
// rail/status-words.ts
import type { AgentAnswer } from "./agent-answer.ts";
import type { StorageStatus } from "./rail-names.ts";

export type AgentLineState = "working" | "waiting" | "no_agent" | "connected" | "absent";
export interface AgentLine {
  readonly state: AgentLineState;
  readonly text: string;
  readonly loud: boolean;
  readonly speaking: boolean;
  readonly waitedMs: number | null;
}
export interface Standing {
  readonly code: string;
  readonly message: string;
  readonly copy: string | null;
}
export interface StatusFacts {
  readonly status: StorageStatus | null;
  readonly answer: AgentAnswer | null;
  readonly standing: Standing | null;
  readonly now: number;
}
export interface StatusView {
  readonly status: StorageStatus | null;
  readonly agentState: AgentLineState | null;
  readonly text: string;
  readonly title: string;
  readonly loud: boolean;
  readonly speaking: boolean;
  readonly agedMs: number | null;
  readonly tip: string;
  readonly copies: "handoff" | "standing" | null;
}
export interface BannerView {
  readonly shown: boolean;
  readonly state: AgentLineState | null;
  readonly text: string;
  readonly check: string;
  readonly agedMs: number;
  readonly name: string | null;
  readonly button: string;
  readonly message: string;
}
export declare const STATUS_TEXT: Readonly<Record<StorageStatus, string>>;
export declare const STATUS_SHORT: Readonly<Record<StorageStatus, string>>;
export declare const LIMIT_SEPARATE_STORAGE_NO_HELPER: "A second window in a separate browser profile cannot be detected.";
export declare function agentLine(answer: AgentAnswer | null, now: number): AgentLine | null;
export declare function statusView(facts: StatusFacts): StatusView;
export declare function bannerView(view: StatusView, answer: AgentAnswer | null): BannerView;
export declare function ageLabel(ms: number): string;
```

```ts
// rail/card-wait.ts
import type { Item } from "../../../contract/record.ts";
import type { AgentAnswer } from "./agent-answer.ts";
import type { StorageStatus } from "./rail-names.ts";

export interface CardWait {
  readonly overdue: boolean;
  readonly waitedMs: number | null;
  readonly text: string;
}
export interface WaitFacts {
  readonly status: StorageStatus | null;
  readonly answer: AgentAnswer | null;
  readonly refused: boolean;
  readonly held: boolean;
  readonly now: number;
}
export declare function waitsOnAgent(item: Item): boolean;
export declare function cardWait(item: Item, facts: WaitFacts): CardWait;
```

```ts
// rail/card-words.ts
import type { StoredItem } from "../../../domain/values.ts";
import type { ChoicePage } from "./choice-answer.ts";

export declare const COLLAPSED_LINE_MAX: 60;
export declare function clipAtWord(text: string | null | undefined, max?: number): string;
export declare function collapsedLineText(item: StoredItem | null | undefined, max?: number, page?: ChoicePage | null): string;
export declare function isUnchangedDraft(item: StoredItem | null | undefined): boolean;
export declare function isQuietDraft(item: StoredItem | null | undefined): boolean;
export declare function emptyPageLines(fileName: string | null | undefined): readonly string[];
```

```ts
// rail/run-summary.ts
import type { StoredItem } from "../../../domain/values.ts";

export interface RunSummaryBlock {
  readonly label: string;
  readonly moved: boolean;
  readonly text: string;
}
export interface RunSummary {
  readonly first: string;
  readonly second: string;
  readonly blocks: readonly RunSummaryBlock[];
}
export declare function runSummary(item: StoredItem | null | undefined): RunSummary | null;
```

```ts
// rail/choice-answer.ts
import type { StoredItem } from "../../../domain/values.ts";

export interface ChoiceButton {
  readonly textContent: string | null;
  getAttribute(name: string): string | null;
}
export interface ChoiceGroupElement {
  getAttribute(name: string): string | null;
  getElementsByTagName(tag: "button"): Iterable<ChoiceButton>;
}
export interface ChoicePage {
  getElementsByClassName(name: string): Iterable<ChoiceGroupElement>;
}
export declare function choiceAnswerText(item: StoredItem | null | undefined, page?: ChoicePage | null): string;
```

```ts
// rail/time-words.ts
export declare function timestampLabel(at: string | null | undefined): string;
export declare function captionTimeLabel(at: string | null | undefined, now?: Date): string;
export declare function fullTime(at: string): string | null;
```

```ts
// rail/card-place.ts
import type { Item } from "../../../contract/record.ts";
import type { TabName } from "./rail-names.ts";

export interface Placed {
  readonly at: number;
  readonly sequence: number;
}
export declare function paneForItem(item: Item): TabName;
export declare function activityAt(item: Pick<Item, "updated_at" | "created_at" | "reply">): number;
export declare function standsBefore(first: Placed, second: Placed): boolean;
export declare function placeIn(order: readonly Placed[], card: Placed): number;
```

```ts
// rail/turn.ts
export type MakeElement = (tag: string, className?: string, text?: string) => HTMLElement;
export interface TurnNames {
  readonly cap?: string; readonly who?: string; readonly time?: string;
  readonly text?: string; readonly files?: string; readonly file?: string;
}
export interface TurnOptions {
  readonly side: "you" | "agent";
  readonly who?: string | null;
  readonly at?: string | null;
  readonly text?: string;
  readonly bubble?: HTMLElement;
  readonly files?: readonly unknown[] | null | undefined;
  readonly names?: TurnNames;
}
export interface Turn {
  readonly cap: HTMLElement;
  readonly who: HTMLElement;
  readonly time: HTMLElement | null;
  readonly bubble: HTMLElement;
  readonly files: HTMLElement | null;
}
export declare function fillTurn(host: HTMLElement, make: MakeElement, options: TurnOptions): Turn;
export declare function setTurnTime(time: Element | null | undefined, at: string | null | undefined): void;
```

```ts
// rail/rail-width.ts
export declare const RAIL_MIN_WIDTH: 280;
export declare const RAIL_EDGE_GAP: 16;
export declare const RAIL_DEFAULT_CSS_WIDTH: string;
export declare function clampRailWidth(width: unknown, viewportWidth?: number | null): number | null;
export declare function defaultRailWidth(viewportWidth: number | null): number;
```

```ts
// rail/toast-swipe.ts
export declare const TOAST_SWIPE_SLOP: 6;
export declare const TOAST_SWIPE_MAX_PX: 120;
export declare const TOAST_FLING_MIN_PX: 24;
export declare const TOAST_FLING_SPEED: 0.5;
export interface SwipeSampler { lastX: number; lastAt: number; velocity: number }
export interface SwipeGesture { readonly dx: number; readonly velocity: number; readonly width: number }
export declare function sampleSwipeVelocity(sampler: SwipeSampler, x: number, at: number): number;
export declare function toastSwipeThreshold(width: number): number;
export declare function shouldDismissSwipe(gesture: SwipeGesture): boolean;
```

The five `*-css.ts` files each export one `string`: `FRAME_CSS`, `HEAD_CSS`, `CARD_CSS`, `FOOT_CSS`, `TOAST_CSS`. `END_REVIEW`, `PRESENT`, `PDF` and `MARK_DONE` keep their members and words, but for `END_REVIEW.FAILED` (D6).

### B6b: pieces that stand alone

```ts
// rail/elements.ts
import type { MakeElement } from "./turn.ts";

export declare function maker(doc: Document): MakeElement;
export declare function setText(node: Node, text: string): boolean;
export declare function setAttribute(node: Element, name: string, value: string | null): boolean;
export declare function setHidden(node: HTMLElement, hidden: boolean): boolean;
export interface Box { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
export declare function boxOf(node: Element): Box;
```

```ts
// rail/popover.ts
export type ClosedBy = "button" | "escape" | "outside" | "other";
export interface PopoverOptions {
  readonly doc: Document;
  readonly shadow: ShadowRoot;
  readonly owner: HTMLElement;
  readonly button: HTMLElement;
  readonly show: () => void;
  readonly hide: (by: ClosedBy) => void;
  readonly closesOnTab?: boolean;
}
export interface Popover {
  open(): boolean;
  close(by: ClosedBy): boolean;
  isOpen(): boolean;
}
export interface PopoverGroup {
  add(options: PopoverOptions): Popover;
  closeAll(): void;
}
export declare function createPopovers(): PopoverGroup;
```

```ts
// rail/head-menu.ts
import type { PopoverGroup } from "./popover.ts";

export type MenuChoice = "copy" | "export" | "collapse-cards" | "expand-cards" | "present" | "shortcuts";
export interface HeadMenu {
  readonly node: HTMLElement;
  open(from?: "first" | "last"): void;
  close(): void;
  isOpen(): boolean;
}
export declare function createHeadMenu(doc: Document, shadow: ShadowRoot, popovers: PopoverGroup, choose: (choice: MenuChoice) => void): HeadMenu;
```

```ts
// rail/shortcuts-panel.ts
import type { SendKey } from "../../../domain/gestures.ts";
import type { PopoverGroup } from "./popover.ts";

export interface ShortcutsPanel { readonly node: HTMLElement; open(): void; draw(): void }
export declare function createShortcutsPanel(
  doc: Document, shadow: ShadowRoot, popovers: PopoverGroup, menuButton: HTMLElement,
  key: { read(): SendKey; choose(key: SendKey): void }
): ShortcutsPanel;
```

```ts
// rail/pdf-tray.ts
import type { PopoverGroup } from "./popover.ts";

export interface PdfTray { readonly node: HTMLElement; setEnabled(enabled: boolean): void }
export declare function createPdfTray(doc: Document, shadow: ShadowRoot, popovers: PopoverGroup, ask: () => void): PdfTray;
```

```ts
// rail/style-dropdown.ts
import type { PanelView } from "./style-panel.ts";
import type { PopoverGroup } from "./popover.ts";
import type { StyleHandlers } from "./rail-types.ts";

export interface StyleDropdown {
  readonly node: HTMLElement;
  draw(available: boolean, view: PanelView | null): void;
}
export declare function createStyleDropdown(doc: Document, shadow: ShadowRoot, popovers: PopoverGroup, handlers: () => StyleHandlers): StyleDropdown;
```

```ts
// rail/pane-head.ts
import type { ActiveFilter } from "../storage/preferences.ts";
import type { PopoverGroup } from "./popover.ts";
import type { TabName } from "./rail-names.ts";

export interface PaneHead {
  readonly node: HTMLElement;
  readonly notes: readonly HTMLElement[];
  drawFilter(filter: ActiveFilter): void;
  drawSearch(typed: string, says: string): void;
}
export declare function createPaneHead(
  doc: Document, shadow: ShadowRoot, popovers: PopoverGroup, tab: TabName,
  on: { search(typed: string): void; filter(pick: ActiveFilter): void }
): PaneHead;
```

```ts
// rail/pane-search.ts
import type { ActiveFilter } from "../storage/preferences.ts";

export declare const SEARCH_MISS_ATTR: "data-lahe-search-miss";
export declare function searchMatches(text: string | null | undefined, query: string | null | undefined): boolean;
export interface PaneSearch {
  set(query: string, filter: ActiveFilter): string;
  filterChanged(filter: ActiveFilter): void;
  watch(pane: HTMLElement): void;
  stop(): void;
}
export declare function createPaneSearch(win: Window & typeof globalThis, says: (words: string) => void): PaneSearch;
```

```ts
// rail/failure-list.ts
import type { ChipStore } from "../storage/chips.ts";
import type { FailureList } from "./rail-types.ts";
import type { Standing } from "./status-words.ts";

export interface FailureBook extends FailureList {
  standing(): Standing | null;
}
export declare function createFailureList(
  storage: { readonly store: ChipStore; readonly reviewId: string } | null,
  changed: { chips(): void; standing(): void }
): FailureBook;
```

```ts
// rail/chip-rows.ts
import type { Chip, RailAction } from "./rail-types.ts";
import type { ClipboardPort } from "./clipboard.ts";

export interface ChipRows { readonly node: HTMLElement; draw(chips: readonly Chip[]): void }
export declare function createChipRows(
  doc: Document, clipboard: ClipboardPort | null,
  on: { act(action: RailAction): unknown; dismiss(code: string): void }
): ChipRows;
```

```ts
// rail/clipboard.ts
export interface ClipboardPort { writeText(text: string): Promise<void> }
export interface CopyResult { readonly ok: boolean; readonly text: string; readonly error?: string }
export declare function copyText(clipboard: ClipboardPort | null, text: string): Promise<CopyResult>;
```

```ts
// rail/end-panel.ts
import type { EndAnswer, EndPrompt } from "./rail-types.ts";

export interface EndPanel {
  readonly node: HTMLElement;
  ask(prompt: EndPrompt): Promise<EndAnswer>;
  isRunning(): boolean;
  drop(): void;
}
export declare function createEndPanel(doc: Document, shown: (open: boolean) => void): EndPanel;
```

```ts
// rail/refusal-panel.ts
import type { RefusalInfo } from "./rail-types.ts";

export interface RefusalPanel {
  readonly node: HTMLElement;
  show(info: RefusalInfo): void;
  hide(): void;
  pending(): void;
  nudge(): void;
}
export declare function createRefusalPanel(doc: Document, on: { takeover(): void; dismiss(): void }): RefusalPanel;
```

```ts
// rail/toast-stack.ts
import type { ToastGoneReason } from "./rail-names.ts";
import type { ToastReport, ToastSpec } from "./rail-types.ts";

export interface ToastClock { setTimeout(run: () => void, ms: number): number; clearTimeout(timer: number): void }
export interface Toast extends ToastSpec { readonly id: string; readonly key: string }
export interface ToastScreen {
  draw(shown: readonly Toast[], more: number): void;
  leave(id: string): void;
}
export interface ToastStack {
  show(spec: ToastSpec): string | null;
  dismiss(id: string, reason?: ToastGoneReason): boolean;
  open(id: string): boolean;
  hold(id: string, held: boolean): void;
  mount(screen: ToastScreen): void;
  unmount(): void;
  list(): readonly Toast[];
  report(): ToastReport;
  duration(ms?: number): number;
}
export declare function createToastStack(clock: ToastClock | null): ToastStack;
```

```ts
// rail/toast-screen.ts
import type { ToastScreen, ToastStack } from "./toast-stack.ts";

export interface ToastColumn extends ToastScreen { readonly node: HTMLElement; place(allowance: number | null): void }
export declare function createToastColumn(doc: Document, stack: ToastStack, now: () => number): ToastColumn;
```

```ts
// rail/rail-grip.ts
export interface RailGrip { readonly node: HTMLElement; draw(width: number, max: number): void }
export interface WidthPort {
  current(): number;
  chosen(): number | null;
  set(width: number | null, keep: boolean): void;
  viewport(): number | null;
}
export declare function createRailGrip(doc: Document, shadow: ShadowRoot, rail: HTMLElement, width: WidthPort, now: () => number): RailGrip;
```

```ts
// rail/pill.ts
import type { PillSpot } from "../storage/preferences.ts";
import type { StatusView } from "./status-words.ts";

export interface PillView {
  readonly held: number;
  readonly late: string | null;
  readonly title: string;
  readonly open: number;
  readonly total: number;
  readonly fresh: number;
}
export interface Pill {
  readonly node: HTMLElement;
  readonly dot: HTMLElement;
  draw(view: PillView): void;
  drawDot(view: StatusView): void;
  place(spot: PillSpot | null): void;
  release(): void;
}
export declare function spotFromRect(
  rect: { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number },
  view: { readonly width: number; readonly height: number }
): PillSpot;
export declare function createPill(doc: Document, on: { open(): void; moved(spot: PillSpot): void }): Pill;
```

```ts
// rail/rail-morph.ts
export declare function shellOf(rail: HTMLElement): HTMLElement;
export declare function morph(rail: HTMLElement, pill: HTMLElement, change: () => void): boolean;
```

### B6c: the cards and the frame

```ts
// rail/rail-memory.ts
import type { Preferences, RailPreferences } from "../storage/preferences.ts";

export interface RailMemory {
  read(): RailPreferences;
  change(next: Partial<RailPreferences>): void;
}
export declare function createRailMemory(store: Pick<Preferences, "readUiPreferences" | "writeUiPreferences"> | null, reviewId: string | null): RailMemory;
```

```ts
// rail/held-queue.ts
import type { Item } from "../../../contract/record.ts";

export interface HeldPort {
  isHeld(reviewId: string): boolean;
  pendingEvents(reviewId: string): readonly { readonly [field: string]: unknown }[];
  readItem(reviewId: string, id: string): Item | null;
}
export interface HeldNow {
  readonly on: boolean;
  readonly items: ReadonlySet<string>;
  readonly count: number;
}
export declare const NOT_HELD: HeldNow;
export declare function heldNow(store: HeldPort | null, reviewId: string | null): HeldNow;
```

```ts
// rail/card-view.ts
import type { Failure } from "../../../contract/failures.ts";
import type { Item, ItemState } from "../../../contract/record.ts";
import type { StoredReply } from "../../../domain/values.ts";
import type { ChoicePage } from "./choice-answer.ts";

export type ChipState = ItemState | "held" | "refused";
export interface TurnView {
  readonly who: string;
  readonly at: string | null;
  readonly text: string;
  readonly files: readonly string[];
  readonly loud: boolean;
}
export interface CardView {
  readonly kind: string;
  readonly at: string | null;
  readonly state: ItemState | "held";
  readonly chip: { readonly state: ChipState; readonly words: string; readonly closedByReviewer: boolean; readonly closeable: boolean };
  readonly quiet: boolean;
  readonly handEdit: boolean;
  readonly quote: string;
  readonly badges: readonly string[];
  readonly earlier: readonly TurnView[];
  readonly reply: TurnView | null;
  readonly notice: string;
  readonly line: string;
  readonly folded: boolean;
}
export interface CardInputs {
  readonly item: Item;
  readonly state: ItemState | null;
  readonly held: boolean;
  readonly refusal: Failure | null;
  readonly badges: readonly Failure[];
  readonly message: StoredReply | null;
  readonly notice: string | null;
  readonly folded: boolean;
  readonly closeable: boolean;
  readonly page: ChoicePage | null;
}
export declare function cardView(inputs: CardInputs): CardView;
export declare function sameTurns(first: readonly TurnView[], second: readonly TurnView[]): boolean;
```

```ts
// rail/card-node.ts
import type { CardWait } from "./card-wait.ts";
import type { CardView } from "./card-view.ts";
import type { PopoverGroup } from "./popover.ts";

export interface CardEvents {
  fold(id: string): void;
  activate(id: string): void;
  close(id: string): void;
  quoteChanged(node: CardNode): void;
}
export interface CardNode {
  readonly node: HTMLElement;
  readonly body: HTMLElement;
  readonly continuation: HTMLElement;
  readonly quote: HTMLElement;
  draw(view: CardView, today: string): boolean;
  drawWait(wait: CardWait): boolean;
}
export declare function createCardNode(doc: Document, shadow: ShadowRoot, popovers: PopoverGroup, id: string, on: CardEvents): CardNode;
```

```ts
// rail/quote-more.ts
export interface QuoteWatch { changed(quote: HTMLElement): void; shown(): void; stop(): void }
export declare function toggleQuote(quote: HTMLElement): void;
export declare function markQuote(quote: HTMLElement, overflows: boolean): void;
export declare function createQuoteWatch(frame: (run: () => void) => number): QuoteWatch;
```

```ts
// rail/pane-order.ts
import type { Placed } from "./card-place.ts";

export interface PlacedNode extends Placed { readonly node: HTMLElement }
export interface PaneOrder {
  place(card: PlacedNode): boolean;
  drop(card: PlacedNode): void;
  first(): PlacedNode | null;
}
export declare function createPaneOrder(pane: HTMLElement): PaneOrder;
```

```ts
// rail/card-list.ts
import type { ChoicePage } from "./choice-answer.ts";
import type { HeldNow } from "./held-queue.ts";
import type { PopoverGroup } from "./popover.ts";
import type { RailMemory } from "./rail-memory.ts";
import type { RailCards } from "./rail-types.ts";
import type { TabName } from "./rail-names.ts";
import type { WaitFacts } from "./card-wait.ts";

export interface CardTally { readonly active: number; readonly done: number; readonly open: number; readonly total: number }
export interface CardListHost {
  readonly memory: RailMemory;
  readonly page: ChoicePage | null;
  held(): HeldNow;
  facts(): Pick<WaitFacts, "status" | "answer" | "now">;
  changed(what: "tally" | "record"): void;
  activate(id: string): void;
  folded(id: string, folded: boolean): void;
  close(id: string): void;
  canClose(): boolean;
  isStored(id: string): boolean;
}
export interface CardList extends Omit<RailCards, "batchCards" | "revealCard"> {
  tally(): CardTally;
  drawWaiting(): void;
  mount(shadow: ShadowRoot, panes: Readonly<Record<TabName, HTMLElement>>, popovers: PopoverGroup): void;
  unmount(): void;
  focusLeft(): void;
  paneShown(): void;
}
export declare function createCardList(host: CardListHost): CardList;
```

```ts
// rail/status-dot.ts
import type { CopyResult } from "./clipboard.ts";
import type { StatusView } from "./status-words.ts";

export interface StatusDot { readonly node: HTMLElement; readonly row: HTMLElement; draw(view: StatusView): void }
export declare function createStatusDot(doc: Document, copy: () => Promise<CopyResult> | null): StatusDot;
```

```ts
// rail/wait-banner.ts
import type { CopyResult } from "./clipboard.ts";
import type { BannerView } from "./status-words.ts";

export interface WaitBanner { readonly node: HTMLElement; draw(view: BannerView): void; copied(result: CopyResult): void }
export declare function createWaitBanner(doc: Document, copy: () => void): WaitBanner;
```

```ts
// rail/overdue-notice.ts
import type { StoragePort } from "../storage/browser-storage.ts";
import type { AgentAnswer } from "./agent-answer.ts";
import type { ToastSpec } from "./rail-types.ts";
import type { BannerView } from "./status-words.ts";

export interface OverdueNotice { see(banner: BannerView, answer: AgentAnswer | null, presenting: boolean): void }
export declare function createOverdueNotice(
  storage: StoragePort | null, reviewId: string | null, toast: (spec: ToastSpec) => string | null, open: () => void
): OverdueNotice;
```

```ts
// rail/hold-button.ts
import type { HeldNow } from "./held-queue.ts";

export interface HoldButton { readonly node: HTMLElement; draw(held: HeldNow): void }
export declare function createHoldButton(doc: Document, press: () => void): HoldButton;
```

```ts
// rail/tab-strip.ts
import type { CardTally } from "./card-list.ts";
import type { TabName } from "./rail-names.ts";

export interface TabStrip {
  readonly node: HTMLElement;
  draw(current: TabName, tally: CardTally, fresh: Readonly<Record<TabName, number>>): void;
}
export declare function createTabStrip(doc: Document, select: (tab: TabName) => void): TabStrip;
```

```ts
// rail/empty-pane.ts
export interface EmptyPane { readonly node: HTMLElement; draw(hasCards: boolean): void }
export declare function createEmptyPane(doc: Document): EmptyPane;
```

```ts
// rail/rail-frame.ts
import type { ChipRows } from "./chip-rows.ts";
import type { EmptyPane } from "./empty-pane.ts";
import type { EndPanel } from "./end-panel.ts";
import type { HeadMenu } from "./head-menu.ts";
import type { HoldButton } from "./hold-button.ts";
import type { PaneHead } from "./pane-head.ts";
import type { PdfTray } from "./pdf-tray.ts";
import type { Pill } from "./pill.ts";
import type { PopoverGroup } from "./popover.ts";
import type { RailGrip } from "./rail-grip.ts";
import type { TabName } from "./rail-names.ts";
import type { RefusalPanel } from "./refusal-panel.ts";
import type { ShortcutsPanel } from "./shortcuts-panel.ts";
import type { StatusDot } from "./status-dot.ts";
import type { StyleDropdown } from "./style-dropdown.ts";
import type { TabStrip } from "./tab-strip.ts";
import type { ToastColumn } from "./toast-screen.ts";
import type { WaitBanner } from "./wait-banner.ts";

export interface RailPieces {
  readonly popovers: PopoverGroup; readonly grip: RailGrip; readonly dot: StatusDot; readonly styles: StyleDropdown;
  readonly pdf: PdfTray; readonly menu: HeadMenu; readonly shortcuts: ShortcutsPanel; readonly banner: WaitBanner;
  readonly tabs: TabStrip; readonly heads: Readonly<Record<TabName, PaneHead>>; readonly empty: EmptyPane;
  readonly chips: ChipRows; readonly refusal: RefusalPanel; readonly hold: HoldButton; readonly end: EndPanel;
  readonly pill: Pill; readonly toasts: ToastColumn;
}
export interface RailParts extends RailPieces {
  readonly host: HTMLElement;
  readonly surfaceHost: HTMLElement | null;
  readonly shadow: ShadowRoot;
  readonly rail: HTMLElement;
  readonly panes: Readonly<Record<TabName, HTMLElement>>;
  readonly limit: HTMLElement;
}
export declare function buildFrame(doc: Document, into: ShadowRoot | HTMLElement, make: (shadow: ShadowRoot, rail: HTMLElement) => RailPieces): RailParts;
```

```ts
// rail/rail.ts
import type { Highlights } from "../protection/highlight.ts";
import type { StoragePort } from "../storage/browser-storage.ts";
import type { Store } from "../storage/store.ts";
import type { ClipboardPort } from "./clipboard.ts";
import type { RailReport } from "./rail-report.ts";
import type { ActiveFilter } from "../storage/preferences.ts";
import type { AgentLine, BannerView, StatusView } from "./status-words.ts";
import type { CopyResult } from "./clipboard.ts";
import type { Rail } from "./rail-types.ts";
import type { TabName } from "./rail-names.ts";

export interface TickClock { setInterval(run: () => void, ms: number): unknown; clearInterval(timer: unknown): void }
export type RailStore = Pick<Store,
  | "readItem" | "pendingEvents" | "isHeld" | "setHeld" | "readUiPreferences" | "writeUiPreferences"
  | "readSendKey" | "writeSendKey" | "readChips" | "writeChips">;
export interface RailOptions {
  readonly document?: Document | null;
  readonly store?: RailStore | null;
  readonly reviewId?: string | null;
  readonly highlights?: Pick<Highlights, "surface" | "pageScheme" | "refreshScheme" | "setHidden">;
  readonly present?: boolean;
  readonly now?: () => number;
  readonly timers?: TickClock | null;
  readonly clipboard?: ClipboardPort | null;
  readonly sessionStorage?: StoragePort | null;
}
export interface RailForTests {
  currentFilter(): ActiveFilter;
  filterPopoverIsOpen(tab: TabName): boolean;
  setSearch(tab: TabName | "edits", text: string | null): string;
  searchFor(tab: TabName): string;
  agentLine(): AgentLine | null;
  statusLine(): StatusView;
  statusText(): string | null;
  waitBanner(): BannerView;
  pillWait(): { readonly late: boolean; readonly text: string; readonly title: string };
  copyHandoff(): Promise<CopyResult>;
  heldCount(): number;
  pillNewCount(): number;
  width(): number | null;
  setWidth(width: number | null, options?: { readonly persist?: boolean }): number | null;
  railAllowance(): number;
  focusGrip(): boolean;
  toastDuration(ms?: number): number;
  menuIsOpen(): boolean;
  openMenu(): void;
  closeMenu(): void;
  openStylePanel(): boolean;
  clickStyleAsk(): true | null;
  dismissRefusal(): boolean;
}
export type BuiltRail = Rail & RailReport & RailForTests;
export declare function createRail(options?: RailOptions): BuiltRail;
export declare const shared: BuiltRail;
```

```ts
// rail/rail-report.ts
import type { CardList } from "./card-list.ts";
import type { RailParts } from "./rail-frame.ts";
import type { ToastStack } from "./toast-stack.ts";

export type RailReport = Readonly<Record<
  | "statusLineInfo" | "waitBannerInfo" | "pillWaitInfo" | "holdInfo" | "statusRowCount" | "gripInfo"
  | "chipControls" | "menuInfo" | "pdfInfo" | "endInfo" | "refusalButtonInfo" | "refusalWordsInfo"
  | "refusalNudged" | "refusalShown" | "renderNoteInfo",
  () => unknown
>> & {
  readonly cardWaitInfo: (id: string) => unknown;
  readonly cardStateInfo: (id: string) => unknown;
};
export interface ReportSources { parts(): RailParts | null; readonly cards: CardList; readonly toasts: ToastStack }
export declare function createRailReport(sources: ReportSources): RailReport;
```

### Notes on the parts that are easy to get wrong

- **`pane-order.ts`.** One sorted array per pane. In place means that the neighbor before stands before the card and the card stands before the neighbor after. Otherwise take it out, look its place up by halves with `placeIn`, and make one `insertBefore`. The last place is before `null`, as today, so the DOM order around the footer does not change.
- **`card-node.ts` keeps the last view it drew** and compares field by field. `earlier` and `reply` are rebuilt only when `sameTurns` says no. Compare the day as well (R19).
- **`card-view.ts` must stay cheap.** A quiet draft check and a run's summary parse markup. Do them only for a draft and for a record with new blocks, which is what `isQuietDraft` and `runSummary` test first.
- **Do not compare records by identity.** The store hands out copies.
- **`card-list.ts` keeps the tally** by taking a card's old share away and adding its new one. Test it against a plain count over 1,000 random steps.
- **Which cards wait** is a set, kept with the tally: cards for which `waitsOnAgent` is true, that is `isUnansweredReady` without the ones the page check holds, and those drawn as held. R107 visits that set.
- **`choice-answer.ts`** uses `getElementsByClassName`, whose list is live and kept by the browser, and picks the groups with the asked name from it. More than one is no answer, as today.
- **`popover.ts`** has the one copy of the two-listener rule: the root is closed, so the document sees a press in the rail as a press on the host, and only a listener inside the root can tell the owner from the rest. The tray and the menu also close on Tab.
- **`rail-morph.ts`.** `shellOf` copies the frame without its panes' cards, then the first cards that fit in the pane's height, measured from its top and not from where it is scrolled. Today's copy also shows the top, since a copy has no scroll.
- **`rail-memory.ts`** reads once and keeps the value, and `change` writes the whole bucket with the new part in it (D13). The rail is the bucket's only writer in a window. Two windows on one review still overwrite each other, as today.
- **`toast-stack.ts`** asks its screen for the first frame through `draw`; the screen calls `hold(id, false)` when the frame has come. In a hidden tab no frame comes, so the clock waits.
- **`rail-types.ts` and the real object.** `createRail` gives `BuiltRail`: the interface, the reports, and what only tests call. Product code is typed against `Rail`.

### Styles and tokens: one home

Board rows LAHE-one-home-for-styles and LAHE-zoom-theme-copy. No look changes.

| What | Home | Who reads it, and when |
| --- | --- | --- |
| The rail's tokens, light and dark | `rail/rail-theme.ts`: `RAIL_TOKENS`, `RAIL_TOKENS_DARK` | the rail and `zoom.js` in B6a |
| The rail's rules | the five `*-css.ts` files, joined by `rail-theme.ts` as `RAIL_CSS` | the rail |
| `--dim` | `zoom.js` | only the zoom view uses it |
| The comment box, `editing.js`, the Active tab's own sheet | literal colors today | B10, B11 and B7 replace them by `var(--token)`. B10 puts `RAIL_TOKENS` on the surface once, for everything drawn there |
| The Library's accent (`catalog_page.js`) | stays in the server, which may not import browser code | a unit test in B6a reads both files and compares the two values |
| The document style | `vendor/stclair-doc-style/` | untouched: the rail keeps its own set |

Checked by reading: each token that `zoom.js` copies has the same value in `overlay.js`.

### Bridges

| Part | Manifest `path` | `registers` | `modules`, in order |
| --- | --- | --- | --- |
| a | `rail/rail-names.ts`, just before `overlay.js` | `railParts` | `rail-names`, `rail-theme`, `icons`, `head-words`, `end-review-words`, `agent-answer`, `status-words`, `card-wait`, `card-words`, `run-summary`, `choice-answer`, `time-words`, `card-place`, `turn`, `rail-width`, `toast-swipe` |
| b | the same entry | `railParts` | adds the eighteen modules of B6b |
| c | `rail/rail.ts`, at `overlay.js`'s place; the `railParts` entry goes | `overlay` | `rail`, `rail-names`, `status-words`, `card-words`, `run-summary`, `choice-answer`, `time-words`, `card-place`, `turn`, `head-words`, `icons`, `end-review-words`, `rail-width`, `toast-swipe`, `pane-search`, `send-button`, `locked-controls` |

- A script found no name exported twice among these modules. The build refuses one.
- `overlay.js` reads `LAHE.railParts` in the browser. In Node it requires a small forwarder, `src/layer/rail_parts.js`, listed in `FORWARDERS` until B6c.
- Through B6a and B6b `LAHE.overlay` keeps every name it has. The names of section 3 go in B6c.
- `zoom.js` keeps reading `LAHE.railParts.RAIL_TOKENS` until B7. If B7 is not merged when B6c is, `rail-theme` joins the `overlay` entry and `zoom.js` reads it there.
- `LAHE.overlay.FILTER` and `TAB` are plain objects with the values of today.

### Tests

New, under `test/unit/browser/review-layer/rail/`, one file per module that holds a rule: those named in section 6, and `agent-answer`, `choice-answer`, `turn`, `elements`, `popover`, `toast-stack`, `pane-order`, `rail-memory`, `held-queue`, `card-node`. The rest is drawn by a browser and is held by the specs of section 8.

- `support/fake-element.ts` is new: an element of the few members `elements.ts` uses, that counts each write.
- Counting cases use two sizes, 100 cards and 1,000, and expect the same number at both.
- Write the sentences out in the tests. Do not import them.
- `status-words.test.ts` walks a table of every status, agent state, standing failure and sign age, and expects no sentence that says "down" or "not answering" unless `HELPER_UNREACHABLE` stands or the status is "kept locally" with nothing standing.

## 11. Order of work, and the cut

Each step is tested before the next. Each part is one branch and one merge, and passes the gate, its named specs and its share of section 9.

**B6a, about 2,100 lines out of `overlay.js`. A Sonnet builder.**

1. `rail-names`, `icons`, the two word files, `time-words`, `rail-width`, `toast-swipe`.
2. `run-summary`, `choice-answer`, `card-words`, `card-place`, `turn`.
3. `agent-answer`, `status-words`, `card-wait`, **with today's words**. The new sentences come in B6c, so B6a changes nothing that anyone sees. The builder writes the R113 to R118 cases as `todo`.
4. The styles. Compare `RAIL_CSS` with the old string, byte for byte, before anything else reads it.
5. `rail-types`, the `railParts` entry, `overlay.js` and `zoom.js` reading from it, `conflict-toast.ts`'s import.

*Exports to the others:* everything above. After this merge B7, B8 and B9 can start.

**B6b, about 2,300 lines more. A Sonnet builder.**

1. `elements`, `popover`, `clipboard`.
2. `failure-list` and `chip-rows` (D5, D10).
3. `toast-stack` and `toast-screen` (D3).
4. `head-menu`, `shortcuts-panel`, `pdf-tray`, `style-dropdown` (D14).
5. `end-panel` with `index.js` 1253 (D6), `refusal-panel`.
6. `rail-grip`, `pill`, `rail-morph` (D7, D11).
7. `pane-search`, `pane-head`.

After each step `overlay.js` makes the piece in `mount`, hands it its view, and loses its own code for it. So each step runs in the product.

*Exports to B6c:* the pieces. *Needs from B6a:* the words and `rail-types`.

**B6c, the rest. An Opus builder.** The cards, the refresh and the focus rules are where work is lost when they are wrong.

1. `rail-memory`, `held-queue`.
2. `card-view`, `pane-order`, `quote-more`, `card-node`.
3. `card-list`. Run the card steps of section 9 here, before going on.
4. The status pieces with R113 to R118 and R74 (D1, D2, D4, D8).
5. `tab-strip`, `empty-pane`, `hold-button`, `rail-frame`.
6. `rail` and `rail-report`; the bridge; `overlay.js` becomes a forwarder; `rail_parts.js` and its entry go. The whole run of section 9, with the pictures.

**Is it safe to merge the parts one at a time?** Yes. After B6a and B6b the old file still owns the cards, the refresh and the frame, and `LAHE.overlay` has all its names. The one thing that crosses a part is `mount`: B6b replaces what it builds and not when. The risk is a long life of the middle state, since `overlay.js` is then half and half. B6c should follow B6b directly.

**In parallel:** B6b and B7, B8, B9 share `src/shared/manifest.js` and the bridge test, one line each. B6b and B8 both run `reply_toast`.

**A Linux machine with Chromium is enough** for all three. Firefox and WebKit at the checkpoint matter more than usual: focus, `:focus-visible` and the pointer capture of three drags differ there, and the rail has had bugs in each.

**The review** of B6c goes to a stronger model or a second one, with `pane-order.ts`, `card-node.ts` and `card-list.ts` read line by line.

The builders' contracts name: Laziness Protocol, Subtract Before You Add, Minimize Reader Load, Migrate Callers Then Delete Legacy APIs, Redesign From First Principles, Type System Discipline, Test Behavior Not Implementation, Prove It Works; and `PERFORMANCE.md`, read in full.

## 12. What was run for this spec

One Linux machine, 4 cores, Node 24.24.0, Chromium. The scripts are outside the repository.

| Run | Result |
| --- | --- |
| A search for every member of the rail and the module, comments left out | section 3 |
| Work per operation, rail alone, 100 and 400 cards | section 4 |
| Work per operation, real boot on `large-review.html` with 361 records | section 4 |
| The same with a rail that skips unchanged calls | commit 309 ms to 144 ms |
| The new placing rule against the old, 300 runs of 200 steps | without focus, 0 of 200 runs differ; with a card held, 84 of 100 do (D9). 266,090 comparisons against 769,068 |
| Each sentence of section 5 marked proved | read from the rail's own report |
| A takeover between two windows and a real server, twice | "The Lahe program is down" for 54 ms, and 22 s in the unfocused window |
| A page that replaces its body, with focus in a card's box; and a refresh of every card before it | R27, R100, R4 |
| `content-visibility: auto` on 350 cards | a width step from 33 ms to 6 ms |
| The signatures of section 10 | compile; a wrong one is refused |
| 16 unit suites that load the rail, unchanged code | 279 passed, 0 failed |
| `rail_chips` and `rail_second_window`, unchanged code | 9 passed, 0 failed |

No other browser spec was run, and nothing in Firefox or WebKit. `lahe` helpers running before and after: 0 and 0.

## 13. Comments to move

### File headers

| File | `read-when` |
| --- | --- |
| `rail-names.ts` | Comparing with a tab, a filter, a status or a card mark of the rail from another file. |
| `rail-types.ts` | Calling the rail, or adding something a caller may do with it. |
| `rail-theme.ts` | Changing or reading a color of the rail, light or dark. |
| `icons.ts` | Changing an icon of the rail, or checking one against a newer Heroicons. |
| `head-words.ts` | Changing the words of the menu, the PDF button, Mark as done or the pill. |
| `end-review-words.ts` | Changing what ending a review says or counts. |
| `agent-answer.ts` | Reading a new field of what the server says about the agent. |
| `status-words.ts` | Changing what the rail says about the connection or the agent, or when it says something false. |
| `card-wait.ts` | A card turns amber too early, too late or never. |
| `card-words.ts` | Changing the line of a folded card, or a card shows for a draft that changed nothing. |
| `run-summary.ts` | Changing how a card sums up free writing. |
| `choice-answer.ts` | A choice card shows the wrong answer. |
| `time-words.ts` | Changing how the rail writes a time. |
| `card-place.ts` | A card is in the wrong tab or in the wrong order. |
| `turn.ts` | Changing a turn of a conversation, or the list of changed files under a name. |
| `rail-width.ts` | Changing how wide the rail may be. |
| `toast-swipe.ts` | A swipe dismisses a toast too easily, or not at all. |
| `frame-css.ts` | Changing how the rail, its panes, the grip or the pill look. |
| `head-css.ts` | Changing how the head, its menus or its panels look. |
| `card-css.ts` | Changing how a card, its chip or a turn of its conversation looks. |
| `foot-css.ts` | Changing how the foot of the rail, a problem chip or the two questions look. |
| `toast-css.ts` | Changing how a toast looks or moves. |
| `elements.ts` | Writing to a node of the rail. |
| `popover.ts` | Something that hangs over the rail does not close, or closes too early. |
| `head-menu.ts` | Adding a menu item, or the menu and its groups misbehave. |
| `shortcuts-panel.ts` | Changing the shortcuts panel or the send key switch. |
| `pdf-tray.ts` | Changing the PDF button. |
| `style-dropdown.ts` | Changing how the style list is drawn. |
| `pane-head.ts` | Changing the search box or the filter button. |
| `pane-search.ts` | The search finds the wrong cards, or misses a card that changed. |
| `failure-list.ts` | A problem chip comes back, does not go, or counts wrongly. |
| `chip-rows.ts` | Changing what a problem chip shows or offers. |
| `clipboard.ts` | Copying something from the rail. |
| `end-panel.ts` | Changing the question before a review ends. |
| `refusal-panel.ts` | Changing what a read-only window shows. |
| `toast-stack.ts` | A toast stays too long, goes unseen, or shows twice. |
| `toast-screen.ts` | Changing how a toast is pressed, dragged or placed. |
| `rail-grip.ts` | Dragging the rail wider misbehaves. |
| `pill.ts` | The collapsed pill shows the wrong thing, or cannot be moved. |
| `rail-morph.ts` | The move between the rail and the pill is slow or leaves something behind. |
| `rail-memory.ts` | The rail forgets a setting, or adding one. |
| `held-queue.ts` | A held comment is not shown as held, or the count is wrong. |
| `card-view.ts` | Changing what a card shows. |
| `card-node.ts` | Changing how a card is built, or a refresh disturbs one. |
| `quote-more.ts` | A long passage cannot be opened out. |
| `pane-order.ts` | Placing a card is slow, or moves a card that should stay. |
| `card-list.ts` | A card is lost, doubled, moved under the reviewer, or a refresh is slow. |
| `status-dot.ts` | The dot shows the wrong shape, or its tip misbehaves. |
| `wait-banner.ts` | Changing the banner about comments that wait. |
| `overdue-notice.ts` | The notice about waiting comments comes twice, or not at all. |
| `hold-button.ts` | Changing the Hold button. |
| `tab-strip.ts` | Changing the tabs, their counts or their badges. |
| `empty-pane.ts` | Changing what an empty rail says. |
| `rail-frame.ts` | Adding a piece to the rail, or changing where one stands. |
| `rail.ts` | Changing what the rail does when it opens, collapses, hides or is built again. |
| `rail-report.ts` | A browser spec needs to know something about the rail. |

### Folder docs

`docs/ongoing/code/browser-review-layer-rail.md` gets these sections. Each part adds its own.

> **What the rail promises.** It updates in place. The tool before Lahe rebuilt every card on every repaint, and a half-reworded comment went with it, because a node that is removed never says it lost the focus. So there is no "draw the list". A card with the focus is not removed and not moved, since moving a focused element takes the focus off it in every browser.
>
> **`rail-types.ts`.** The tabs, replay and the entry file are written against this interface. Everything a caller may do is here; what only specs ask is in `rail-report.ts`, because the rail's root is closed and nothing outside can look in.
>
> **`rail-theme.ts` and the `*-css.ts` files.** `:host { all: initial }` keeps the page's fonts and colors out: a closed root stops selectors, not inheritance. The page picks light or dark, not the system. Dark keeps the relationships and not the numbers. A fly-out is placed as fixed, because the rail clips. A chip needs `min-width: 0`, or one long path pushes it wider than the rail.
>
> **`status-words.ts`.** One line says whether the work is stored and whether the agent is on it. There were two once, and they contradicted each other in front of the reviewer. The rail says what it knows: that nothing answered, not that a program is down. A machine at a load of 90 answers late, and telling its owner to restart Lahe, or to hand the work to a second agent, costs more than the wait. The monitor's heartbeat is every 15 seconds, so three quiet minutes are twelve missed beats.
>
> **`card-wait.ts`.** An answer that the page did not bear out is still an answer, so its card is never late. A held or refused item never reached the agent, so nobody is slow.
>
> **`card-list.ts`, `pane-order.ts`, `card-node.ts`.** Both tabs name every card again on each refresh. A card that did not change costs a comparison and nothing else. The order is a sorted list, because looking for a card's place from the top read 130,000 attributes to refresh 400 cards. The store hands out copies, so two equal records are never the same object. The caption's date depends on the day, which is why the day is part of the comparison.
>
> **`held-queue.ts`.** Hold keeps events back; it does not change the record. So "held" is a drawing: a ready item with an event still queued. The queue is read once per refresh. `setCardState("ready")` must not undo the drawing, since the Active tab calls it right after each card.
>
> **`popover.ts`.** Two listeners, because the root is closed. The document sees a press inside the rail as one on the host; with that listener alone, the menu closed before its item was clicked and Export did nothing.
>
> **`pane-head.ts`, and writing only what changed.** Losing the focus happens between a press and its release. Writing the same words into a button at that moment swaps its text node, and WebKit then drops the click.
>
> **`failure-list.ts`.** A standing problem says how things are now, so it is not read back after a reload, and raising it again never counts. Clearing a code with no chip must write nothing: sync does it on each good poll.
>
> **`toast-stack.ts`.** The reviewer works with the rail closed, so an answer behind it is one nobody reads. The clock starts when the toast can be seen. A toast takes no focus, binds nothing on the page, and is removed at the end of its fade: a clear box over someone's page eats clicks. Speed is read over 12 ms, because WebKit and Firefox deliver several moves in one millisecond.
>
> **`refusal-panel.ts`.** A refusal is a fact, not one drawing: an app that navigates builds the rail again, and the chip told the reviewer to press a button that was gone. Its button waits for its answer, because two presses once claimed twice and locked the reviewer out of their own window.
>
> **`end-panel.ts`.** The focus lands on the way back and not on the door.
>
> **`pill.ts`.** A corner and two offsets, not a point: a phone turns and an address bar slides away. `touch-action: none`, or the browser takes a finger's drag as a scroll.
>
> **`rail-grip.ts`.** Nothing moves with a transition: a rail that eases toward the pointer feels broken. The chosen width is kept as chosen and cut to the window when drawn.
>
> **`rail-morph.ts`.** The state changes at once and a copy moves. The copy holds what can be seen.
>
> **`rail-memory.ts`.** One bucket, written whole, so every field goes in each time. Leaving one out was how folding the rail lost the pill's place.

The history of how each control came to look as it does stays in the feature folders and in git.

### Other docs

| Doc | Edit | Part |
| --- | --- | --- |
| `docs/ongoing/STYLE_GUIDE.md` 20, 29, 41, 47, 55, 337 to 339 | the tokens' new home; the zoom viewer no longer copies | a |
| `CLAUDE.md`, "The icons are copied" | `icons.ts` in place of `overlay.js`; the three names stay | a |
| `docs/ongoing/BRAND.md` 24 | the files that hold the rail's words | a |
| `docs/ongoing/STYLES.md` 9, 116 | `style-dropdown.ts` | b |
| `docs/ongoing/PERFORMANCE.md` | rules 3 and 4 name `card-list.ts` and `elements.ts`; four new cases; "a commit repaints every Done card" is measured again and says what is B8's | c |
| `docs/ongoing/CHOICE_BUTTONS.md` 86, `docs/CONTRACTS.md` 391, 517, 1796 | the new paths | c |
| `docs/ongoing/code/browser-review-layer.md` | the `Rail` interface in one line | a |
| `parts/target_layout.md` 105 | the new modules | c |

`docs/ongoing/code/contract.md` 350 says that a heartbeat over 45 seconds old "means the process is gone, not slow". On a loaded machine that is not so. SV3 owns the rule behind it; correct the sentence in B6c.

## 14. Open questions

The spec is written as if every recommendation were accepted.

1. **Put `content-visibility: auto` on cards that are not hovered, focused or open?** It is the only cure found for the layout of a long pane (33 ms to 6 ms per width step with 350 cards). It clips what hangs out of a card, and the scroll bar's size changes as cards are met. Recommended: not in this slice. A board row of its own, after B8, with the pictures of section 9 as its test.
2. **Three quiet minutes before "nobody is listening" (D4)?** The server could do it instead, by a longer heartbeat. That would also change the Library and `lahe status`. Recommended: the rail now, and SV3 decides whether the server should say "late" itself.
3. **The new words of D2.** The old ones were the owner's own. Recommended: change them, since they are false on a slow machine, and show the owner both in the progress page.
4. **Fold the detail of five chips (D5) in the rail, or through `folded` in `failures.ts`?** `folded` also hides the remedy, which should stay in sight. Recommended: in the rail, with the one exception by code.
5. **Edit `index.js` 1253 in B6b (D6)?** One line in B12's file. Recommended: yes.
6. **Start B7, B8 and B9 after B6a?** The plan says after B6. Recommended: yes for B9 at once, and for B7 and B8 too, since `Rail` is fixed; their counts are measured again after B6c.

### Carried to other slices

- **B8:** a refresh of the Done tab reads every record and rebuilds every earlier thread. With this slice's rail that is most of what a commit costs.
- **B9:** a window that loses the review must not make the status "kept locally" (`sync.js` 3658 with 1637). "Stored" stands while words are on their way (1649). `takeover()` should tell "no answer" from "refused", so `index.js` 895 does not call a late answer another window.
- **B10:** `RAIL_TOKENS` on the surface, and the comment box reading them.
- **B12:** putting the host back in a replaced body loses the pane's scroll and the focus. `railState()` before and `applyRailState` after would keep both, if the state is taken before the body goes; the observer is told only after.
- **SV3:** the 45 seconds, and the sentence in `contract.md`.
- **SV4:** `markdown.js` 559 marks the page as "pandoc missing" also when pandoc was only too slow. The rail then asks for an install that is not needed.

### Board rows

| Row | This slice |
| --- | --- |
| LAHE-one-home-for-styles | makes it easy: the rail's half is done. The comment box, editing, the tab's sheet and the server's files stay open |
| LAHE-zoom-theme-copy | settles it in B6a |
| LAHE-blocked-storage-says-nothing | makes it easy: a status fact and one sentence in `status-words.ts`. Not built here, since it is a new message |
| LAHE-webkit-toast-x-opens-rail-flake | may settle it. The X keeps its own click, and a press on it starts no swipe. The cause is not known: run that case 20 times in WebKit at the checkpoint |
| LAHE-rail-covers-page-on-phone | leaves it: a change of look |
| LAHE-read-agent-session-file | leaves it. `AgentAnswer` is the one place a better sign would arrive |
| LAHE-edit-hover-outline-check | leaves it: the panel's words come from `gestures.ts` |
| LAHE-linked-docs-rail, LAHE-linked-files-follow-ups | leaves them |
| LAHE-lahe-styles-three-styles-break-under-the-lahe-st | leaves it: about styles, not the rail |
| LAHE-window-goodbye-firefox-flake | leaves it: sync and tests. `present_mode` 147 runs at the checkpoint |
| new, from question 1 | long panes and `content-visibility` |

## Hand-back

**Size.** 118 statements, 56 modules (5 are styles), 343 old unit cases: 96 move, 247 stay, 0 dropped. 46 unused names go. Three browser specs change, by a line or two.

**What someone would notice.**
- The window that loses the review to another no longer says "The Lahe program is down". With a real server it said so for 22 seconds while Lahe was answering.
- After 10 seconds with no answer the rail says "Lahe isn't answering", not that it is down. The message it copies asks an agent to check first.
- "Nobody has picked this up" waits for three quiet minutes from the agent. So a real stop is reported later.
- A toast's 10 seconds start when it can be seen.
- Raw errors of five chips and of ending a review are behind Details.
- The hover text no longer says "not answering" before the first answer.

**Work that grew too fast.**
- Refreshing `N` unchanged cards cost `N` squared: 130,197 attribute reads at 400 cards. New: a sorted order, and no write for an unchanged card.
- Folding a tab wrote all preferences once per card. New: once.
- Collapsing or opening copied the whole rail, 14,803 nodes. New: the cards that fit.
- With Hold on, the queue was copied for each open card. New: once per refresh.
- Each refresh searched the rail for Send buttons. New: only when their words change.

**Not under 50 ms from this slice alone:** a commit (309 ms fell to 144 ms in a trial; the rest is mostly the Done tab, B8) and, under load, the layout of a long pane.

**Limits changed.** Toast clock, double press, swipe speed, menu grace, and the three quiet minutes. No value got shorter.

**Open questions, with my recommendation.**
1. `content-visibility` on cards: later, on its own.
2. Three quiet minutes in the rail: yes; SV3 looks at the server's 45 seconds.
3. Replace the owner's "program is down" words: yes, and show both.
4. Fold chip detail in the rail, not in `failures.ts`: yes.
5. One line of `index.js` in B6b: yes.
6. Start B7, B8 and B9 after B6a: yes.

**The cut.** B6a, words, rules and styles: Sonnet. B6b, the pieces that stand alone: Sonnet. B6c, cards, refresh and frame: Opus, right after B6b. Each merges alone. `Rail` is fixed by B6a.

**Proved by running:** the counts, the false sentences marked so, focus and scroll through a refresh and a replaced body, the placing rule against the old one, and that the signatures compile.

**Only read:** most statements, the older server's path through `sync.js`, the slow pandoc case, and everything about Firefox and WebKit. Milliseconds are single runs. No module body was written, and `content-visibility` was tried on one page only.

## 15. The orchestrator's decisions

These win over anything above that says otherwise.

1. **Accepted as recommended:** open questions 1, 2, 4, 5 and 6, the cut into B6a, B6b and B6c, and who builds each.
2. **Question 3, the words of D2,** goes to the owner with both sentences side by side. Nothing in B6a or B6b depends on it. B6c builds D2 as its last code commit, alone, so it can be left out. D1 and D8 do not wait: they remove a false statement.
3. **R4 changes: a card never moves in the middle of a press.** Focus leaves a field between the press and the release. Today the held card moves at that moment, so the button under the pointer can leave before the release, and the click is lost. WebKit does not focus a pressed button, so there it can also happen inside the card itself. New rule: while a pointer that went down inside the rail's root is still down, a move that waits goes on waiting. It lands after the click was delivered, or at `pointercancel`. When focus leaves with no press in progress, the card moves at once, as before. No timer decides it. This is **D18**, and a person would notice it only as a click that works.
4. **D18 is proved before it is fixed.** In B6c, first write a case in `rail_focus`: type in the box of a card that stands low in the pane, so that its activity is the newest, then press with a real mouse, in two steps with a frame between them, (a) a button in the same card and (b) a button in another card that the move would shift. Run it on the old bundle in Chromium and WebKit and write down what happened. It must pass on the new one in both. If the old one passes too, say so in the report and keep the case.
5. **Section 9 gains the press.** Presses in the random steps are made of a press, a frame and a release, and the listeners' calls are compared except where D18 changes them.
6. **What a person notices ships with pictures.** B6b puts before and after pictures of D5 and D6, and B6c of the status sentences (D1, D2, D4, D8), light and dark, in `docs/features/20261112.01_typescript_migration/shots/`, named `b6b-*.png` and `b6c-*.png`. They come from the made-up test pages.
7. **B7, B8 and B9 start from B6a's merge.** B6b tells the orchestrator before it touches `rail-types.ts`.
