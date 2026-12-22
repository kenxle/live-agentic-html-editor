---
read-when: Changing a file in test/support/, or writing a test that needs realistic records.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder.
---

# `test/support/`: what tests share

TypeScript modules that tests import. Nothing here is in either browser bundle. The old path, `src/shared/record_fixtures.js`, forwards to the fixtures so tests that are still JavaScript reach them.

Source files carry no comments except their `read-when` header. The why, the traps and the history live here.

## `data/record-fixtures.ts`: realistic records for tests

Every fixture is a real record: it goes through `newItem`, carries the page fields, and passes `validateItem`. A generator of plausible object literals would let code ship against a shape the real recorder never emits. Fixtures are deterministic for a seed, ids included, so a failing replay test reproduces; ids never come from the random source. The twice-reworded edit exists because a single rewording lets a broken replay pass by accident (the earlier `after` happens to equal `before`). The format-only fixture is text-equal and structure-different, so a comparator that fell back to text would call it a no-op. Every run fixture's words hold the token `zqxcanary`, so a test can prove the change sentence never quotes the run. The forged runs are what a script holding the token could post, one per refusal code. These used to ship inside the review layer so in-page tests could reach them; a spec now builds records in Node and hands them to the page.

## `data/uniqueness-corpus.ts`: the corpus the predicate and the engine share

One corpus judges both the predicate and the anchor engine, so the two cannot drift. Its candidate builder works over an array of block texts. It never emits a structure-only candidate, because a document where every miss also produced one would report "structure only" for every miss, which tells the reviewer nothing; the real engine emits one only when an author's region attribute matched and the text did not.
