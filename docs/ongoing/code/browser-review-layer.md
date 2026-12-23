---
read-when: Changing a file in src/browser/review-layer/ (its top-level files), or working out why one of them does what it does.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder.
---

# `src/browser/review-layer/`: what the layer's parts share

Source files carry no comments except their `read-when` header. The why, the traps and the history live here.

## `listeners.ts`: the listener registry

Pages that re-render (a Turbo morph, a framework repaint) run their setup again, and a handler bound without being unbound piles up for the life of the page. One dev layer did exactly that: after a hundred morphs, one gesture produced a hundred items. So every handler the review layer binds goes through this registry, which lets a remount clear what it is about to bind again, and `count()` makes the leak measurable: `living_in_the_page.spec.js` remounts a hundred times and checks the count is flat. A raw `addEventListener` in layer code is a bug a reviewer can find by searching.

Groups are spelled once, in `GROUP`. A group written as a literal in two files is a leak the count cannot see: the handlers pile up under a name the remount never clears. `inject` clears `document`, `navigation`, `comments` and `editing` on every remount. Three groups are bound once for the life of the page and a remount must never clear them:

- `interaction`: "has the reviewer touched anything lately", which the reload guard asks. A page that forgets the reviewer is reading reloads under them.
- `present`: the show and hide chord. While the review is hidden this is the only listener of ours the reviewer can reach; dropping it would leave no way back.
- `choices`: the choice-button press, judged at click time against the groups on the page now, so it has nothing to bind again.

`overlay` is the rail's own UI, `storage` the second-tab lock, `network` the online and offline events and the lifecycle stream.

Removing a listener from a detached node can throw. The registry swallows that: the entry is gone either way, and a remount should not fail over it.

There is one registry per page, `shared`, made when the module loads; the module's own `on` and `count` act on it. Tests make their own with `createRegistry`.

## `boot/`: coming back

The host that everything is drawn into is not in the server's page, so a rebuilt body, a morph or a client-side navigation can take it away. `inject.ts` comes back after a framework's morph event, a Turbo load, `popstate`, a restore from the browser's page cache, a client-side move, and a page change that left no host. A restore from that cache runs no script, so `pageshow` with `persisted` is its only sign; a fresh load fires `pageshow` too and is ignored.

A remount runs in one task, in this order: clear the `document`, `navigation`, `comments` and `editing` listeners, put the host back if it is gone, bind again, merge the store, ask for a replay pass. Clearing first is the point. Binding before clearing is the leak: one tool re-bound its handlers on every morph, and after a hundred morphs one gesture made a hundred items. It is synchronous because anything put off to a frame runs after the reviewer's next gesture. The observer asks only whether the host is there: a page that redraws on a timer would otherwise remount several times a second.

The history functions are hooked once, at `start`, because a hook added again at each remount would be the same leak. A history call that names the same page (`pageKeyFor`, so a query or fragment is not another page) does nothing: many pages call `replaceState` while scrolling, and each call was a remount and a pass of about 70 ms. Changes to the page itself are the observer's and replay's. `teardown` puts a history function back only while it is still Lahe's; a hook the page added later stays, and Lahe's underneath then only passes the call on.

`install` takes the few members of the document and window it uses, so a test can hand it fakes.

### One copy of the script

A page can run the script twice: two tags, or a framework that runs body scripts at each visit. The second run once replaced every module on `window.LAHE` under the first copy and then threw: replay stopped, and edits no longer came back. So `scripts/build-layer.js` wraps the whole file in a guard. It does nothing when a copy has booted (`window.__lahe`), or when one already ran in a document that is still loading, because a script at the end of the body boots only at `DOMContentLoaded`. It is in the file and not in a module, because by the time a module runs, the others have registered. A new document has neither mark, and `teardown` removes `window.__lahe`. A page can set the name itself and keep Lahe from starting; it can do that in other ways too.

## Reloading a rebuilt page

When the page reloads and what it keeps for the next load is in [browser-review-layer-sync.md](browser-review-layer-sync.md).

## The rail

Everything a caller may do with the panel beside the page is the `Rail` interface in `rail/rail-types.ts`; [browser-review-layer-rail.md](browser-review-layer-rail.md) has the why.
