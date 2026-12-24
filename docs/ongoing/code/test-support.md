---
read-when: Changing a file in test/support/, or writing a test that needs realistic records.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder.
---

# `test/support/`: what tests share

TypeScript modules that tests import. Nothing here is in either file that ships. The old path, `test/support/data/record-fixtures.ts`, forwards to the fixtures so tests that are still JavaScript reach them.

Source files carry no comments except their `read-when` header. The why, the traps and the history live here.

## `data/record-fixtures.ts`: realistic records for tests

Every fixture is a real record: it goes through `newItem`, carries the page fields, and passes `validateItem`. A generator of plausible object literals would let code ship against a shape the real recorder never emits. Fixtures are deterministic for a seed, ids included, so a failing replay test reproduces; ids never come from the random source. The twice-reworded edit exists because a single rewording lets a broken replay pass by accident (the earlier `after` happens to equal `before`). The format-only fixture is text-equal and structure-different, so a comparator that fell back to text would call it a no-op. Every run fixture's words hold the token `zqxcanary`, so a test can prove the change sentence never quotes the run. The forged runs are what a script holding the token could post, one per refusal code. These used to ship inside the review layer so in-page tests could reach them; a spec now builds records in Node and hands them to the page.

## `data/uniqueness-corpus.ts`: the corpus the predicate and the engine share

One corpus judges both the predicate and the anchor engine, so the two cannot drift. Its candidate builder works over an array of block texts. It never emits a structure-only candidate, because a document where every miss also produced one would report "structure only" for every miss, which tells the reviewer nothing; the real engine emits one only when an author's region attribute matched and the text did not.

## `layer/layer-tools.ts`: the layer, with names for the tests

The shipped file puts `version` and `layer` on `window.LAHE` and nothing else. A spec that measures an anchor, counts a page walk or asks the highlight registry needs a function from inside, and it must be the one the running copy uses, not a second copy with a state of its own. So this file is a build entry: it imports `main.ts` and then adds inner names to `window.LAHE`. `test/browser/support/bundles.js` builds three files:

| Bundle | What it is | For |
| --- | --- | --- |
| `layerBundle` | the shipped file, byte for byte | `withLayer`, a real server, and every spec that needs no inner name |
| `toolsBundle` | the same entry with the inner names | `page.addScriptTag`, and what the static test server answers at `/dist/lahe-layer.js` |
| `libraryBundle` | the shipped Library page | the Library specs |

- **Take the shipped file when it will do.** What a running copy does can be read at `window.__lahe.handle`; that needs no tools.
- `addTools(page)` (`with_layer.js`) puts the names on a page that already runs the shipped file. They are a second copy, so only functions that hold no state are among them.
- A constant or a pure function needs no page: require its module in the spec.
- It is in a folder with a `package.json` of its own, because it is an ES module and the older files beside it are CommonJS.
