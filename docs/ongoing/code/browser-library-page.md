---
read-when: Changing anything under src/browser/library-page/, or when the Library page lags, loses typing or focus, or drops a press.
---

# `src/browser/library-page/`: the Library page's script

The Library lists every review on the machine, which is thousands. Source files carry no comments except their `read-when` header. The why and the traps live here. What the Library does is in [LIBRARY.md](../LIBRARY.md). `main.ts` is the start: it holds the state, the events and the order things happen in. The field a name is typed in is `rename-field.ts`, and the buttons' names are in `page-acts.ts`.

## How a draw works

The list is read once into an index (`library.ts`, one review at a time by `listed-review.ts`). The view (`view-model.ts`) is made from the index and the page's state, and holds at most `shown` pieces: card headers and rows, from the top. The drawing (`blocks.ts`) compares each piece with what it was drawn from and touches only the ones that differ. More pieces are drawn as the reader scrolls.

The page used to redraw everything for anything. On a list of 7,200 reviews one typed letter made 115,783 elements. So: no work per review on a click, a poll with nothing new does nothing, and `test/unit/browser/library-page/size.test.ts` and `test/browser/library_large.spec.js` count it.

A closed card has no rows in the page. The browser's own find cannot see into it; the page's search can.

## The list the page holds

The page sends the stamp of the list it holds, and the server answers with what changed since (`held-list.ts`, over `src/domain/library-changes.ts`). The answer may be lost, late, repeated or older than one already taken, so changes are laid over a list only when they say they were made from that very stamp. Otherwise the page asks at once for the whole list. A whole list always wins, even an old one: its older stamp makes the next answer bring it up to date. The random runs in `test/unit/server/library/list-answers.test.ts` lose, delay and repeat answers.

A list with no stamp is kept as it always was. A list with a record changes could not be laid over is held with no stamp, so the next ask is for the whole one, and one bad record still costs only itself. Changes with a bad record in them ask for the whole list too.

A session that did not change is the same object from one held list to the next, and `library.ts` keeps what it read of it: its cards and reviews. So a poll reads only the sessions that moved, and a row that did not change is not drawn again. All of it is thrown away when a live agent comes or goes, because a row's "needs an agent" note rests on that.

## Reading the list

`list-reader.ts` compares the answer's text with the last one before parsing it. A changed list is read in slices of 500 reviews with a task between, so the page answers a click in the middle. `MessageChannel` makes those tasks, because browsers slow `setTimeout` to once a second in a hidden tab. Parsing itself cannot be cut up.

Everything in a list is text from files and agents. A wrong field reads as empty, so one bad record never empties the page.

## Text only

`element` in `elements.ts` is the only way an element is made, and it takes text and attributes. Nothing here assigns HTML. A link's `href` and the address an opened tab is sent to are checked first (`addresses.ts`): this computer's own addresses and Lahe site addresses, over `http:`, and nothing else. So a bad answer can never send the reader off the machine. A browser resolves every name under `.localhost` to this computer, which is why a Lahe site address is safe to follow.

## Opening a review

The tab is opened inside the click, before the request, because a browser blocks a tab opened later. It starts blank with no opener, and is sent on or closed when the answer comes. While the reader is away in it, `focus.ts` moves no focus: in Firefox, focusing something here pulled them back out of the document.

## Asking the helper

One list request at a time, the next 15 seconds after the last answer. No request has a time limit: a slow answer is still the answer, and asking again makes a busy machine busier. After an action the page asks once more even when a request is already out, because that one may have left before the action. The page polls in a hidden tab too: the helper counts it as a reason to stay up. A 401 means the helper restarted and this page's token is dead, so it stops and says to reload.

One refused request is asked again at once and only two in a row are called "not running". A connection can also drop after the answer has begun. That once left the page waiting for good.

An action is never sent twice: a second pick-up could reach an agent twice.

## Names, stars and typing

A new name shows at once; a star changes only when the helper has answered. Either is kept over the list's until a list asked for after the answer arrives. After that the list is right, whoever changed it.

**Leaving a field saves after the press that left it, not before.** A save redraws the row, and the rows under it move. Saving on `focusout` moved the button the reader was pressing from under the pointer, so the press was lost. `rename-field.ts` waits for the pointer to come up and saves in the next task.

A row whose name is being edited is not redrawn, because replacing the field loses the caret and any half-typed word. What was typed is kept until it is saved or cancelled, so a failed save loses nothing. Leaving the field saves, like Enter.

`focusout` also fires when a draw moves the node that holds the field. Those are not the reader leaving, so `rename-field.ts` ignores any that happen during a draw, and `focus.ts` puts the focus back.

A card's header is a `summary`. The browser's own fold is always stopped and the page's state decides. A space typed in a name field inside a header can reach the header as a click, which is ignored.

A session with waiting reviews and others is shown as two cards. An edit belongs to one of them, or two fields would open.

## What the page says

- **An agent is described only as far as it is known:** listening, working, or when it was last active. Calling an agent that went quiet ten minutes ago "watching" was wrong.
- **A card says once what is true of all its rows,** and its rows do not repeat it.
- **Reviews from before sessions get a card per project.** One card of every project's old reviews read as a mix nobody made. A new agent has no session to take over there, so Launch is off and no hand-off message is offered.
- **A refusal is dropped when the agent that refused is no longer the live one.** It was about that agent.
- **After Open, the banner says "waiting" until the agent has answered.** Saying "watching" sooner was a guess.
- **A dev server's page has no hand-over.** An agent cannot start someone's app, and is told to refuse.
- `STARS_UNREADABLE` repeats the failure table's sentence, since the page does not carry the table.

## `copy-text.ts`

`navigator.clipboard` exists only on a page the browser calls secure. Without it, or when it refuses, the text goes into a hidden field and the browser's copy command runs. That must happen inside the click: Safari allows it only then. The field is off screen, not `display: none`, which cannot be selected.
