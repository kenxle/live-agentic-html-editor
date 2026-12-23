---
read-when: Changing a file in src/server/http/, or when a request is refused and you need to know which check refused it.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder.
---

# `src/server/http/`: which request is answered

This folder holds the checks every request passes before a handler sees it, and the handlers. Source files carry no comments except their `read-when` header. The why, the traps and the history live here.

**Loopback is not a boundary.** Any page the browser has open can talk to a local port, and a preflight is something only browsers do. So every request proves itself, here, and nothing is checked in the browser. The first version of the decision is D11 in the original architecture.

**One call site.** `auth.check` runs for every request and picks one block by the route's `auth`. A server that has five checks and forgets the sixth is what this arrangement prevents. The choice is a `switch` over every kind of credential, so a new kind of route does not compile until someone decides its block.

**The log names the check.** Whether outsiders are kept out has to be something a person can read in a file. The values a request brings are quoted and cut before they join a line, because an attacker chooses them. A page can send refusals without end, so a line is written eight times and there are 256 different ones. Eight and not one: a page's `fetch` and its beacon are the same request, and the cross-site test counts one line for each. The key that says two refusals are the same is a hash, so no token is held in memory by it.

**A missing setting refuses.** A review nobody registered has no token to compare, so it is refused, not let through. A server with no CLI secret or no Library token refuses those routes.

## `auth.ts`

A review this server does not hold may be one that `lahe` made on disk a moment ago. It is looked for once before the checks, so a second review does not cost a restart of a server that holds someone's open page. Nothing is wider for it: the token and the origin still decide.

A page on a stable address has a site's name as its origin, which no review lists. The registry decides instead, and only for a review that could answer on that site. By then every other check has passed: no other failed check is ever looked at again.

## `check-parts.ts`

Secrets are compared with `crypto.timingSafeEqual`, so how long a refusal takes does not say how much of a guess was right. The review checks live in the contract and keep their own comparison. The refusal sentence and the way a header is read come from the contract too, so each exists once.

## `catalog-check.ts`

The page carries the token, so a name pointed at this computer by someone else must not load it: that is the Host check. `library.lahe.localhost` is compared exactly, because "library" is the only name that reaches the Library. The port-free form is as safe as the other, since a browser sends every `*.localhost` name to this computer itself.

`Sec-Fetch-Site` is set by the browser and never by a script. A document under review on another port sends `same-site`, and it is the page most likely to run a script the reviewer did not write. The Library page alone opens for a top-level navigation from anywhere, so a link to it works. That is safe: the page that linked cannot read it, cannot frame it, and has no handle on it. WebKit calls a click from `<name>.lahe.localhost` cross-site and the other two call it same-site; an earlier rule refused WebKit's.

A pass never carries an origin, so no answer to a Library route can gain a CORS header.

The token lives in memory. A restart refuses the old page's token, and the page asks for a reload.

## `site-check.ts`

These routes let a caller name a folder to serve. A browser sends an Origin with every cross-origin fetch and every post, and the CLI sends none, so any Origin at all is refused.

## `proof.ts`

The menu bar app signs each request instead of sending the secret, so a program squatting on the port learns nothing it can use. `test/fixtures/menubar/proof_vectors.json` holds every intermediate value, and the Swift app checks the same file.

Used nonces are in memory only. A capture taken just before a restart would meet an empty list, so a signature older than the server's start is refused. The app's first request after a start can be refused once for that; its next is signed after it. A nonce is kept only after everything else passed, so nobody without the secret can fill the list. The headers are checked before the body is read, so a page cannot make the server hold large bodies.

## The handlers

`routes.ts` names a handler for every route, so a route with none does not compile. A handler gets the id that was checked. It never reads one from the body. `RouteDeps` has no optional field: a test builds the whole of it (`test/unit/server/http/support/rig.ts`, or `test/helpers/route_deps.js` for the tests that are still JavaScript). A handler answers at once unless it waits for a page being drawn, so it is not `async` for nothing.

**A stored comment must wake somebody.** The page takes "accepted" as the end of it, so a line the feed could not take is the server's debt. It is kept and tried again. An event stored before gets a line only when its item still waits: a review adopted by a new session has a feed that never had the old lines, and that agent would wake for finished work. The line's `item` has to be a safe id, and the event has to be the one that was stored: an agent reads the feed, and a page could otherwise put a sentence of its own in it.

The review is folded before the line is written, because the agent that wakes reads `review.json` at once.

An agent is woken by a transition and never by typing: `item.ready`, and `item.reopened`.

**A page posts only what a page does.** A review made again from its log takes its token, its owner and its origins from `review.created`, `review.adopted` and the origin events, and every script on a reviewed page can read the token. So `events.append` takes the six types the review layer sends and rejects the rest one by one. The check comes after the duplicate check, so an event that is on disk is never answered as refused.

**What the post may answer.** A post that was refused must never look taken, and one that was taken must never look refused: the page keeps the words until it is told. A write that fails is a 500, the page keeps the words and sends them again, and whatever did land comes back as a duplicate.

**`review.write` is for commands.** Its token is one that any script on the page can read, and such a script could record any path as that review's page. A browser marks every request to this computer with `Sec-Fetch-Site`, and no script can take that off. So the mark is the refusal, checked after every other check. Safari before 16.4 does not send it. It is one change: one write of `meta.json`, one append, one of `service.json`.

**A fault is not a refusal.** A page that hears "malformed" gives its words up; one that hears "could not do this just now" sends them again. A 500 says nothing of what failed, because the reason can name the state folder.

**What the rail hears** (`agent-answer.ts`). What waits is counted once for each `seq` of a log, not once for each poll. The oldest item is dated from when it last became work, not from when the card was made, and a comment held in the browser from its release. An item the page check holds open is dated from the agent's reply: the agent answered, so nobody has been silent. A review with no session is never told that no agent is listening.
