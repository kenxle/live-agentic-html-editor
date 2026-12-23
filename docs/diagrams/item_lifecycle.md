---
read-when: Changing the states a comment or edit moves through, or when an item sits in the wrong state.
---

# Item lifecycle

Every comment you leave and every edit you make is one "item," and at any moment it sits in exactly one of four states. This diagram is `src/shared/lifecycle.js`'s transition table drawn as a picture; every arrow below also names who is allowed to draw it, because that rule is the whole reason the diagram exists.

```mermaid
stateDiagram-v2
    [*] --> draft : reviewer starts typing, or presses a choice button

    draft --> draft : reviewer keeps typing (every keystroke saved, revision unchanged)
    draft --> ready : reviewer sends (Enter by default, or an edit committing)

    ready --> draft : reviewer starts rewording it (first changing keystroke, comment or edit)
    draft --> ready : reviewer's wording matches the committed text again, or commits (bumps the revision)

    ready --> handled : agent, naming the CURRENT revision, says it made the change
    ready --> not_handled : agent, naming the CURRENT revision, says it did not, with a reason

    not_handled --> ready : reviewer answers it from the card, back to the agent
    not_handled --> draft : an older page's withdrawal, still honored (today's page never sends one)
    draft --> not_handled : an older page typing the refused wording back, still honored
    handled --> ready : reviewer reopens it (the fix did not land)

    ready --> handled : reviewer marks it done (Mark as done on the card's chip)
    not_handled --> handled : reviewer marks it done (Mark as done on the card's chip)
```

## The four states, in plain words

- **draft**: the reviewer is still typing. It is saved so nothing is lost, but no agent can see it yet. Every keystroke is written to browser storage, in that item's own key. The helper gets a backup copy far less often: at most once every 10 seconds while typing, plus leaving the box, hiding the tab, and leaving the page. See `docs/features/20260922.01_draft_write_cost/01_spec_draft_write_cost.md`.
- **ready**: the reviewer sent the comment (Enter by default, Cmd-Enter if the switch says so), or an edit committed. An agent may now act on it.
- **handled**: an agent said it made the change, or the reviewer marked the card done themselves. The record's `closed_by: "reviewer"` says which.
- **not_handled**: an agent said it did not, and left a reason the reviewer reads on the card.

## What the page shows in each state

The page differs from the file only while an item is `ready`, waiting for the agent's answer. Replay writes only those (`record.isReplayable`). Once the agent answers, `handled` or `not_handled`, the page shows the file. A refused item's words stay on its card with the reason, and are not drawn onto the page. The rail's open count still counts `not_handled` (`record.isOutstanding`). See `docs/features/20261011.01_stuck_replayed_blocks/01_spec_flag_dont_hold.md`.

## What to notice

- **A press on a choice button is a draft and a ready in the same tick.** The reviewer types nothing; the click mints the record and confirms it at once (`docs/ongoing/CHOICE_BUTTONS.md`). Pressing a different answer before the agent replies is the ordinary reword path, a press after `not_handled` is the ordinary reopen, and a press after `handled` is a new item. No arrow is added.

- **Every arrow names an actor.** The reviewer is the only one who can move an item from `draft` to `ready`, or take it back from `ready` to `draft`. An agent can never do either. An agent may only move an item OUT of `ready` (to `handled` or `not_handled`), and only for the exact revision it named. If the reviewer reworded the comment after the agent read it, the agent's reply names a revision that no longer applies, and the move is refused rather than silently swallowing the rewording. The two `handled` arrows the reviewer draws ("Mark as done") are separate rows in the table from the agent's, so the record can say who closed the item.
- **The reviewer can close any outstanding card.** On a `ready` or `not_handled` card, including one the page check is holding with `handled_not_on_page`, the state chip opens a menu with "Mark as done". The browser posts an `item.closed` event naming the item and its current revision, and nothing else. The helper moves the item to `handled` with `closed_by: "reviewer"` only if it is still outstanding at exactly that revision. A close naming an older revision is dropped, like a stale reply. The close clears `handled_not_on_page`, never runs the page check, and takes the item off the agent's drain. Every agent reply after it is refused. In Done the card reads "You marked this done.", its chip reads "Done", and it never counts as "1 new". review.json shows it with `closed_by_reviewer: true`. Rewording or reopening it is a new revision, which is new work and drops the mark.
- **Rewording a ready item takes it off the agent's desk first.** The reviewer's first changing keystroke moves it from `ready` back to `draft`, for both a comment and an edit. Nothing about it reaches an agent while it sits there, the same as any other draft. Typing the wording back to match what was last committed puts it back to `ready` with nothing changed; committing new wording also puts it back to `ready`, and that is the one move that bumps the revision. The withdrawal itself is sent to the helper at once rather than waiting for the draft floor, so the agent stops seeing the old wording as ready the moment the reviewer starts changing it.
- **An answer that crosses a rewording waits in the page.** The agent can answer the sent words in the moment before the helper hears of the first key. The page keeps that answer and touches neither the record nor the card. When the old words are typed back it is applied; when new words are sent it was an answer to the older ones, and the card says so.
- **A comment draft found after a reload is sent at a new revision.** It may be a sent comment a reload caught in the middle of a rewording, and at the old revision no agent would be woken. Only a draft this page made and never sent is first sent at revision 1.
- **An edit a page left as a draft is committed by the next page that holds the review.** A crash, or losing the review to another window, can cut an edit off. A first edit is then sent at revision 1, a reworded one at the next. Leaving the page and Present mode commit by themselves. An edit whose end cannot be saved, because the browser's storage is full, stays open instead.
- **A refused edit is not reworded on the page.** It is not on the page, so typing in that passage starts a new item and the refused one keeps the words the agent answered. To send it back to the agent, the reviewer answers from its card, which moves it `not_handled` to `ready`. The `not_handled` to `draft` arrows above stay legal so the helper still honors a withdrawal an older page sent, and the rest of this bullet describes that older behavior: typing into a `not_handled` edit took it to `draft` on the first changing keystroke, sent at once, and later keystrokes wait for the draft floor. Committing makes it `ready` at a new revision. Typing the wording back puts it back to `not_handled` with the same revision and the agent's reason still on it. The helper honors this withdrawal even though a reply names the same revision. That covers a committed item that is `not_handled`, or `ready` while carrying a reply (a question, or a handled claim the page does not show). A `handled` item still stands, and so does a draft that was never committed: a late draft from before the first commit is stale content, not a withdrawal. While withdrawn, every agent reply to the item is refused, even one naming its current revision. Crash recovery of a reworded refused edit commits it, the same as leaving the page: the next page commits it as `ready` at a new revision, the way a withdrawn ready edit recovers.
- **The helper never moves anything on its own.** It is not listed as an actor anywhere in the table. It only records moves the reviewer or the agent tell it about, and projects the result.
- **`question` is a reply status, not a state.** An agent asking a question leaves the item exactly where it is, in `ready`, because the work is still outstanding; the question and its answer live on the card.
- **A `handled` reply does not always move the item.** For a hand edit, the helper reads the built page first. It holds the item only when the item's `after` text is not in that page and the passage was left alone: the item's `before` is still on the page as whole blocks, exactly once, or nothing the review is built from was written since the reviewer committed that wording. An agent that changed the passage, in any words, did work, and whether it was the right work is the reviewer's to judge on the page. When the item is held, the agent's answer is folded (its words land on the card) and the item stays exactly where it was, in `ready`, carrying `handled_not_on_page: true`. It is still on the reviewer's card and still on the agent's drain list, and the card says the change has not reached the page. A comment is never checked, because there is nothing to look for, and a page that cannot be read answers "cannot tell", which is treated as present. See `src/server/store/handled-check.ts`.
- **A free-writing run follows the same lifecycle, with one rule added.** One sitting is one item, and a block that belongs to an outstanding item reopens that item at a new revision. Until the agent places the run, the first changing keystroke takes it off the agent's drain like any reword, so the agent never places a half-written run. Once the item is `handled`, its blocks are the page's own and a new sitting is a new item. For a run, the helper's check judges the run's blocks by their words only when nothing in the review was written. Once the run is handled, the page check leaves it alone: a block the page later drops or retags stays as the page shows it. See `docs/ongoing/FREE_WRITING.md`.
- **`reopened` is a transition, not a fifth box.** It is just the `handled` to `ready` arrow above, drawn for the case where the reviewer decides a fix did not actually land. The browser's page check makes one other reopen, the stamp round: it asks the agent for a `data-lahe-id` missing from an HTML source. That round is between the tool and the agent, the reviewer's card still reads handled, and replay writes nothing for it.
- **A failed transition throws, on purpose.** `src/shared/lifecycle.js` fails loudly rather than ignoring an illegal move, so a bug in a reply handler shows up immediately instead of quietly retiring the wrong item.
- **Deletion is not on this diagram** because it is not a lifecycle transition, but it is worth knowing: a reviewer can delete their own outstanding work from `draft`, `ready`, or `not_handled`. A `handled` item cannot be deleted, because the agent already changed the source and the record is the only thing saying so; the reviewer takes a handled change back a different way (undo), which asks the agent to remove it rather than erasing the history that it happened.
