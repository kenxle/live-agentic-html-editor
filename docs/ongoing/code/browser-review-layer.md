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

## Reloading a rebuilt page

When the page reloads and what it keeps for the next load is in [browser-review-layer-sync.md](browser-review-layer-sync.md).

## The rail

Everything a caller may do with the panel beside the page is the `Rail` interface in `rail/rail-types.ts`; [browser-review-layer-rail.md](browser-review-layer-rail.md) has the why.
