---
read-when: Changing when the page says it cannot reach Lahe, or looking at what those messages look like.
---

# False alarms on the page: quiet for a short gap, then one plain sentence

## The problem

The beige box at the foot of the chat bar said "the local helper is not reachable" for gaps of a few seconds, and "this page's address is not registered" on pages whose address was fine. Both were long and technical. There were three causes:

- **One failed request was enough.** Requests timed out after 2 seconds, so any restart or stall showed the box.
- **"Not registered" was a guess.** When a request failed and the helper's health check then answered, the page took that to mean its address was refused. A helper that stalls for 2 seconds and recovers looks exactly the same. So does a page with an old token, which was also told its address was wrong.
- **An old message came back.** Messages are kept in browser storage. After a reload, "not registered" was shown again and nothing ever cleared it, even on a page that worked.

## What happens now

**A gap under 10 seconds shows nothing.** That holds for a page that just opened as well as one that was working. The 10 seconds run from when the first request that failed, or is still waiting, was sent. The chip goes by itself on the next request Lahe accepts.

**Words typed during a gap are sent as soon as it ends.** The page used to wait for its next retry, which could be 30 seconds away. Now the first accepted request sends them at once.

**"Doesn't know this page's address" needs Lahe to say so.** See the next section. A request with no answer never counts.

**A slow answer is used, however late.** The page used to give up on every request after 2 seconds, throw the answer away and ask again, so on a busy Mac a healthy Lahe looked dead: replies never appeared, every post was sent again, and a first claim lost this way ended in "open in another window". Now a request is let finish, with a limit of 30 seconds, and the page asks nothing of the same kind meanwhile. With Lahe taking 4 seconds over every answer, a page makes 17 requests a minute instead of 57. Copy and Export wait 4 seconds, because a person is waiting; then they give this page's items, which the first line says.

**One connection chip at a time.** They are rival answers to one question, so a new one replaces the old.

**A chip about the connection belongs to one page load.** It is no longer brought back from storage. The same goes for the "older helper" chip, whose words are unchanged. Other messages, such as a failed copy, are still kept.

### What else changes at the same moment

| On screen | What it does |
| --- | --- |
| The status dot, its hover text, and the storage line on it | They read the same state as the chip. They hold their last reading during a gap and change with the chip. |
| The dot's words when the page is refused | The dot used to say "The Lahe program is down" and copy a restart request, even beside an address chip. Now it says the chip's sentence and copies the chip's message. For a real outage its words are unchanged. |
| The agent lines, the late banner and the late cards | They are drawn from the same status, so they change with it. |
| "A second window in a separate browser profile cannot be detected" | It shows only while an outage or a refusal is showing. It used to show on a new page before the first answer too. |
| Send buttons, comment boxes and read-only state | A gap does not change them. Only another window, or an older helper, makes a page read-only. |

## How the page knows its address is the problem

**The choice: the helper says so.** The page asks the health check about its own review, and the answer has a new field, `address_known`. The other option was to guess from the pattern of failures, which is what went wrong before.

- **It is asked per review.** The browser's own permission check passes when any review knows the address, so a general "do you know me" would be wrong for this page.
- **The page can already read it.** Health answers any page, with no token. That did not change.
- **It uses the same rule as the real check,** so the two cannot disagree.
- **"No" has to stand for 5 seconds.** The helper looks on disk for a new review at most every 3 seconds, so a page opened the moment its review is made can hear one wrong "no".

**What an unrelated website learns:** that its own address is not known, which it would find out from any other request. A review that exists and one that does not get the same answer. A page that names no review gets no such field.

**The service contract number stays at 17.** The field is an addition. Raising the number would turn pages read-only against a helper that works. When the field is missing, the page falls back to behavior: the address chip needs 10 seconds of requests being turned away at once, not timing out, with the helper up throughout.

When Lahe knows the address and still turns everything away for 10 seconds, the page's token is what is left, so the page says that instead.

## The words

Each chip shows the sentence and its button. The rest is behind **Details**, closed until clicked. "Copy for your agent" copies the full message, with the page address, the origin or program address, the review id and the fix.

| When | Sentence | Button |
| --- | --- | --- |
| No answer for 10 seconds | Lahe isn't answering. Your work is kept in this browser and will send when it's back. | none |
| Address not known | Lahe doesn't know this page's address, so nothing can be sent from here yet. Your work is kept in this browser. | Copy for your agent |
| Token refused | Lahe won't accept work from this copy of the page. Your work is kept in this browser, so reload the page to try again. | Copy for your agent |
| Blocked by the page's content policy | This page's security settings block Lahe, so nothing can be sent from here yet. Your work is kept in this browser. | Copy for your agent |
| Open in another window (the panel, and the chip) | This review is open in another window, so this one is read-only. | Review here instead (panel), Review here (chip) |

If "Review here instead" is pressed and fails, the panel opens its Details, because the reason is then the answer to what the reviewer just did. The same panel also appears when the running helper is older than the page. It used to say "open in another window" there, which was false. It now says "This page is read-only" with the reason on show.

## What it looks like

Taken from the built page by the demo below. The second-window chip normally gives way to the panel, so its picture was made by raising it directly.

### Not answering

| Before | After | Details open |
| --- | --- | --- |
| ![](before_not_answering_light.png) | ![](after_not_answering_light.png) | ![](after_not_answering_details_light.png) |
| ![](before_not_answering_dark.png) | ![](after_not_answering_dark.png) | ![](after_not_answering_details_dark.png) |

### Address not known

| Before | After | Details open |
| --- | --- | --- |
| ![](before_address_light.png) | ![](after_address_light.png) | ![](after_address_details_light.png) |
| ![](before_address_dark.png) | ![](after_address_dark.png) | ![](after_address_details_dark.png) |

### Token refused (before: told its address was wrong)

| Before | After | Details open |
| --- | --- | --- |
| ![](before_token_light.png) | ![](after_token_light.png) | ![](after_token_details_light.png) |
| ![](before_token_dark.png) | ![](after_token_dark.png) | ![](after_token_details_dark.png) |

### Blocked by the page's policy

| Before | After | Details open |
| --- | --- | --- |
| ![](before_blocked_light.png) | ![](after_blocked_light.png) | ![](after_blocked_details_light.png) |
| ![](before_blocked_dark.png) | ![](after_blocked_dark.png) | ![](after_blocked_details_dark.png) |

### Second window

| Before | After | Details open | The chip |
| --- | --- | --- | --- |
| ![](before_second_window_light.png) | ![](after_second_window_light.png) | ![](after_second_window_details_light.png) | ![](after_second_window_chip_light.png) |
| ![](before_second_window_dark.png) | ![](after_second_window_dark.png) | ![](after_second_window_details_dark.png) | ![](after_second_window_chip_dark.png) |

## See it on a real page

From this branch's checkout, with Node 24 and `npm install` done:

```
node docs/features/20261222.01_false_alarms/demo_page_messages.js
```

It starts its own Lahe on a free port with a temp state folder, and never touches the everyday one. It prints one address per message:

- **Isn't answering:** open the working page, then press Enter in the terminal to pause Lahe. Press Enter again within 10 seconds and nothing shows. Leave it longer and the chip appears, then goes when you press Enter. Type a comment while it is paused to see it send afterwards.
- **Second window:** open the working page in a second tab.
- **Address not known, token refused, blocked:** one address each. They show after about 5 seconds, 10 seconds, and at once.

Ctrl-C stops everything it started.

## Tests

- `test/unit/page_messages.test.js`: the timing rules on a mocked clock, for a stalled helper and a stopped one, on new and working pages. It covers gaps under and over 10 seconds, repeated short gaps, a page nobody is looking at, words typed during a gap (stored within 2 seconds of recovery), a late review, timeouts beside a healthy health check, an older helper, and chips left in storage. Against the old code, 18 of its 20 cases failed.
- `test/unit/health_address.test.js`: `address_known` against a real helper, checked against what the real request gets. It also checks that another website cannot tell a real review from a made-up one.
- `test/browser/page_messages.spec.js`: a real stall, restart, outage, unregistered address and wrong token in Chromium. Each case checks every chip the page ever showed, not only the last. One case puts 3.5 seconds on every answer.
- `test/browser/rail_chips.spec.js`: Details closed by default, opened by a click, and still open after the chip list is redrawn.

## Limits

- A page that is visible but not focused asks Lahe every 30 seconds, so its chip can take that long to go. Clicking into the page asks at once.
- A chip closed with its × stays closed for that review, as before. A later outage then shows only on the dot.
- The rest of the rail still says "helper" in places, such as the dot's storage line. Those words were out of scope.

## To delete at cleanup

- `demo_page_messages.js` in this folder, once nobody needs the demo.
