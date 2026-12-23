---
read-when: Reviewing or merging slice B5c, a replay pass that costs what changed.
---

# B5c: a pass that costs what changed

## Design

**What is kept.** While replay runs on a page it keeps one reading of it, and one observer on the replay root. The reading is a set of facts for each element (its words, children, names, signature and so on). It also holds the places found for each saved text. Replay itself keeps, for each record, the last place and the last comparison. Replay starts the keeping at its first pass and stops it at teardown, or when a pass names another root. Code that opens a page reading for the same root joins the kept one. With no kept reading, everything works as before: a reading lives for one call or one session.

**How a change arrives.** The observer hands over changes after each task, and every question asks it for the ones still waiting first. So a pass inside the task that changed the page sees that change. Lahe's own writes and the reviewer's typing are changes like any other. A change drops the facts it can touch at once, climbing from the changed place to the top. It reads nothing. The next question reads what is missing.

**A fact is only kept for an element inside the root.** An element that leaves loses its facts, with everything in it. An element outside the root is read fresh each time, because no observer sees it change. Facts hang on the element itself (a `WeakMap`), so a page that is gone takes them along.

### Each fact and what makes it stale

| Fact | Made from | Stale when |
| --- | --- | --- |
| skipped, drawing | the tag, `data-lahe` | `data-lahe` changes on the element |
| children, unskipped children, places among siblings | the child list, the children's skipped | the child list changes, or `data-lahe` on a child |
| parts (loose text and block children, in order) | child nodes, text, skipped of what is inside | text or children change in the loose text, or `data-lahe` there |
| words, and where each part starts in them | the parts, the words of block children | anything above, here or below, unless it is inside a skipped element |
| joined line of the siblings | the children's words | the same |
| heading facts | `textContent` of headings, words, siblings | any text or child list below, also inside a skipped element |
| signature | `src alt srcset aria-label id href value`; for an svg everything in it but Lahe's attributes | one of those attributes, or for an svg any change in it |
| names (stamp, author's region, choice group) and the elements below that have one | `data-lahe-id`, `data-review-region`, `data-choice` with `class` | one of those attributes; `class` when `data-choice` is there; an element comes or goes, or its `data-lahe` changes |
| list of all elements, by tag, rings | children, skipped | an element comes or goes, or `data-lahe` changes |
| text and markup, as replay compares them | everything in the element | any change in it at all |
| looks, for guesses | `class id data-review-region`, structure, text | any of these |
| **places found for a saved text** | the words of every element | see below |

An attribute in no row (a `style`, `aria-expanded`) makes nothing stale but the markup of the elements around it.

### Why a found place still stands

The search gives the innermost elements whose words hold the saved text. An element's words hold the words of its block children unchanged, and the loose text it sits in holds the words of an inline child. So a text that is in a child is in the parent, and the search can look in the parent's text to see which child to enter.

A found list is kept after a change only when both hold:

1. **No found element was touched.** None had a change inside it, left, moved, or came under a skipped element. A touched element drops its lists.
2. **The saved text is not in any changed stretch.** A stretch is what came or changed in the page's words, with a margin on each side longer than the saved text. The margin catches a text that runs over the edge, and the closing of a gap when a block goes.

Then nothing new can be found: a new place needs the text to be in changed words, or a place inside it to be gone, and both are ruled out. So a second copy is seen (2), and one that is taken away is seen (1). What follows from the list (which rival the context picks, the climb to the saved tag, the stamp) is worked out again after every change that can matter, from kept facts.

Unicode can break "a child's words are in its parent's": an accent at the start of an inline element joins the letter before it. Such loose text is noticed when it is read, and then no found list outlives a change.

### What replay keeps

- **A place** stands while the record is the same (compared as written out) and nothing a place depends on changed.
- **A comparison** stands while the record, the element's text and its markup are the same. A comparison that looks at the blocks after the element stands only while nothing at all changed.
- **An edit with new blocks** is skipped only when nothing at all changed: not the page, not any record, no open edit.
- What a record tells the rail runs every time, from what is kept. It asks the card first and writes only a difference, as before.

**Growth.** Found lists nobody asked for in the last few changes are dropped. Changes are folded into the set of touched elements, and past a limit all found lists go instead, which costs one search for each record and no reading.
