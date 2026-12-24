---
read-when: Building or reviewing slice SV7 or slice CLI of the TypeScript migration.
---

# SV7 and CLI spec: the server's entry and the commands, rebuilt

Written against `ts/sv7-cli`, which holds everything up to SV5b3. SV6 was being built then: a name of its is marked **[SV6]**. Check each against the merged file before you use it.

**Two chapters. A builder reads one.** Chapter A is SV7, the server's entry (`src/service/index.js`, `request_door.js`). Chapter B is CLI, the commands (`src/cli/`, the last step of `bin/lahe.js`). Chapter C is short and for both: the cut, the board, the questions, what was run.

Most behavior stays. Running today's code turned up these faults. They matter most:

- **A busy server makes eight commands wait for ever.** With the server stopped by a signal, as a machine that swaps does it, `lahe status`, the drain, `lahe monitor`, `session takeover`, `library`, `serve`, `serve --restart` and `review retire` were all still waiting after 26 seconds. They have no limit at all (D20).
- **A start that fails half way never ends.** With the review layer's file missing, `lahe serve` prints its error, stays alive, holds both ports and answers "starting" for ever. `lahe library` then waits for it for ever (D1).
- **One failed step ends the server's timer until a restart.** One error while it looks at the reviews again, and the Library's sweep, that look and the icon's rebuild never run again (D3).
- **A drain can say "nothing waits" about a comment it could not read.** Two reviews, the log of the one with a comment not readable: exit 0, nothing printed (D26). With one review, a monitor ends with exit code 2, which no guide explains (D25).
- **A takeover can be lost.** A rename that read the session before it writes the old number back. *Ran:* two agents then hold one session (D27).
- **One slow name check says "not registered"** on every open `<name>.lahe` page (D5).
- **A failed `lahe install` forgets port 80,** while the forward is still in place (D31).
- **28 of 78 checks that were broken on purpose failed no test** in the unit files that cover them. Each gets one (A5, B5).

"Shown" or "ran" means that today's code was run and did it. Everything else was read.

## Words used here

"Server" is what the code calls the helper. Text that a person or an agent reads still says "helper": slice W1 changes that. No sentence of this spec mixes the two in one change.

# Chapter A: SV7, the server's entry

## A1. Scope

### Old files

| File | Lines | Comment and blank | Part |
| --- | --- | --- | --- |
| `src/service/index.js`, 296 to 482, 546 to 602, 735 to 1249: a request | about 760 | about 230 | SV7a |
| `src/service/request_door.js` | 90 | 40 | SV7a |
| `src/service/index.js`, the rest: the start, the timers, the stop, the probe, the test's start | about 800 | about 330 | SV7b |

### New modules

Under `src/server/`. Each stays under 400 lines.

| Module | Its one job |
| --- | --- |
| **SV7a** | |
| `http/request-door.ts` | who is let in, and when. **Written whole** |
| `http/bodies.ts` | a request's body, up to a limit. **Written whole** |
| `http/answers.ts` | the headers of each kind of answer |
| `http/page-addresses.ts` | is this address good for this review, and may this origin ask |
| `http/server-request.ts` | what the request handling is given |
| `http/preflight.ts` | OPTIONS |
| `http/review-requests.ts` | the routes of a page and of the token |
| `http/command-requests.ts` | `site.bind`, `review.retire` |
| `http/library-requests.ts` | the Library's routes |
| `http/signed-requests.ts` | the menu bar's routes |
| `http/dispatch.ts` | from a Host and a path to one of the five above |
| **SV7b** | |
| `system/listeners.ts` | the ports, and `::1` beside each |
| `system/pages-port.ts` | which port pages are served on |
| `system/one-server.ts` | is there a server on this state folder already |
| `system/beat.ts` | the 15-second timer. **Written whole** |
| `system/health-probe.ts` | asking `health` while a server starts. Slice CLI drops it |
| `http/layer-script.ts` | the review layer's built file |
| `loading.ts` | what is read before the first request |
| `ready-report.ts` | what `service.json` and the log say of the pages |
| `server-parts.ts` | puts the reviews, the Library, the summary and the routes together |
| `main.ts` | the order of the start and of the stop |
| `direct-start.ts` | a start by a test, from its environment |

Eleven and eleven. No arrow points back:

```text
answers, bodies, request-door   -> contract
page-addresses                  -> sites, reviews, file-review
server-request                  -> auth, bodies, page-addresses, route-types (types)
preflight, *-requests           -> server-request, answers, routes
dispatch                        -> all of the above, route-match
listeners, beat, one-server     -> state-dir, helper-log
server-parts                    -> dispatch (types), library, menu-bar, store, sessions
main                            -> all
direct-start                    -> main
```

### Edits outside the new modules

| File | Edit | Part |
| --- | --- | --- |
| `src/service/index.js` | Loses what SV7a takes and calls it; then becomes a forwarder | a, b |
| `src/server/http/library-routes.ts` | `catalogList` no longer marks the Library as seen. `library-requests.ts` does, when the answer has gone (D4) | a |
| `src/contract/error-body.ts`, `failures.ts` | The row `PROTO_TOO_LARGE`, status 413 (D2). It is in the browser's bundle: the orchestrator rebuilds `dist/` | a |
| `src/server/sites/addresses.ts:361-372, 262` | Three silences before `.lahe` goes off; `proved` as an option (D5) | b |
| `src/server/sites/cli-secret.ts` | `createHeldSecret(dir)`: the secret, read again when its file moved. From `index.js:593-601` | a |
| `src/server/store/ready-reading.ts` | New. **Written whole** in A4: `service.json`, read | b |
| `src/server/store/ready-file.ts` | `mend()`: writes the file again when it is torn, missing or names a dead process (D7) | b |
| `test/helpers/service.js:55` | `SERVICE_ENTRY` is `src/server/direct-start.ts` | b |
| `src/shared/manifest.js` | Two entries move from `NON_BUNDLE_FILES` to `FORWARDERS`, owner `TypeScript SV7` | a, b |

### Forwarders

```js
// src/service/request_door.js, SV7a
module.exports = require("../server/http/request-door.ts");
// src/service/index.js, SV7b
module.exports = require("../server/main.ts");
```

`main.ts` hands on `serve`, `VERSION`, `loadLibrary`, `MAX_BODY_BYTES`, `pagesPortFrom`, `probeHealth` and `HEALTH_PROBE_TIMEOUT_MS`: these seven are all that anything outside uses. `require.main === module` is false in a forwarder, so a test that starts the old path directly starts nothing: that is why the harness names `direct-start.ts`. `harness_service` 298 pins the constant and is edited.

**Dropped, because nothing uses it:** `isOpen` of the door; `helper.server`; `summaryCounters` (now `bodiesBegun()`, one count for all bodies; `summary_routes` 321 is edited); the `typeof x === "function"` tests around `closeAllConnections` and `unref`; the registering of `opts.origins` on every review when no review is named (`index.js:634-640`): `lahe serve --origin` without `--review` did it, no doc names it, and `lahe add` has its own way. The option stays and then says "--origin needs --review" (question 6).

## A2. Behavior

**New** marks a difference; the D number is in A9. "Ready" means that `service.json` is written and the door is open.

### The order of the start (`main.ts`)

- **S1.** The steps, and what each leaves when the server is killed after it. *The order of today's writes was traced from a real start.*

  | # | Step | Writes | Killed here, or failed |
  | --- | --- | --- | --- |
  | 1 | The state folder's path is worked out, and refused inside a checkout | nothing | exit 1 |
  | 2 | The menu's Stop holds and this is not the login item's own start: refuse | nothing | exit 1 with the stop line |
  | 3 | The layer's file is read. **New (D1)**, today after the ports are bound | nothing | exit 1, no port held |
  | 4 | Another server of this folder answers on another port: refuse. **New (D6)** | nothing | exit 1, names the port |
  | 5 | The folder is made, and its `state-id` | the folder, `state-id` | the next start uses them |
  | 6 | The API port, `::1` beside it, the pages port, `::1` beside it, in this order | at most one log line for each | S5 |
  | 7 | From here `health` answers `starting`, and every other request waits | | |
  | 8 | Reviews, old page servers, sites; 50 at a time | a damaged `meta.json` made again (SV5b2, V4) | done again at the next start |
  | 9 | The CLI secret, when there is none | `cli-secret` | the next start uses it |
  | 10 | The parts are made; reviews named by a test are made | those reviews | |
  | 11 | The `.lahe` name server is bound. The checks of the addresses start and are not waited for | | |
  | 12 | **`service.json`** | `service.json` | Killed before: the file of the last server stands. It names a process that is gone; a command asks the port |
  | 13 | The login item's own start takes the Stop marker away | removes `stopped.json` | Killed between 12 and 13: the marker stands, and the login item's next start takes it away |
  | 14 | The window holders are read | nothing | |
  | 15 | The door opens, the clocks start | log lines | |
  | 16 | Behind it, not waited for: old page servers are stopped, the menu's summary looks ahead, `stop-when-quiet.json` of an earlier server is taken away, the self-stop starts | | |

- **S2. Any failure after step 6 closes every port and lets go of the folder,** and `serve` rejects. **New (D1).** Today only a failure in step 8 does. *Ran:* a missing layer file leaves the process up for ever.
- **S3.** A caller of `serve` gets the server only after step 15.
- **S4. `service.json` is written when the server is ready, never before.** A write that fails is a log line (SV5b1), and D7 writes it at the next beat.

### Two starts, and a port that is taken (`listeners.ts`, `one-server.ts`)

- **S5.** What each taken port does:

  | Taken | By | `serve` rejects with |
  | --- | --- | --- |
  | the API port on `127.0.0.1` | anybody | the system's error, `EADDRINUSE`. Nothing was written but step 5 |
  | the pages port on `127.0.0.1` | anybody | "the pages port N is taken by another program, so the helper did not start", with `pagesPort` |
  | `::1` beside either | anybody, or any error but the two below | "[::1]:N (the … port on IPv6) is taken by another program …", code `LAHE_IPV6_TAKEN` (security) |
  | `::1` | nobody: `EADDRNOTAVAIL`, `EAFNOSUPPORT` | nothing: one log line, and `127.0.0.1` alone |

- **S6. Two starts at once on one port:** the port decides. One binds it. The other fails at step 6, and `lahe serve` then finds a server that answers and exits 0. *Ran.*
- **S7. A second server on the same state folder and another port** refuses to start, and says: "the helper for this state folder is already running on port N, so a second one was not started: two would write the same files". **New (D6).** *Ran:* today both run, both write the same logs, and `service.json` names the last one started. When that one stops, the file names a dead process while the first still answers.
  - "Another server" is proved: `service.json` names another port and a live process, and `health` on that port, asked for at most one second, gives this folder's `state_id`.
  - When any of that cannot be told, the start goes on. A slow machine never keeps a server from starting.

### What a request gets while the server is starting (`dispatch.ts`, `request-door.ts`)

- **W1.** `GET /lahe/v1/health`, with no query, no `Origin` and a loopback Host, is answered at once: `ok`, `starting: true`, the versions, `started_at`, `catalog_seen_at: null`, `always_on`, `state_id`.
- **W2.** Every other request waits. That is so for a `health` with a query or an `Origin`: "not registered" is never said by a server that has not looked yet.
- **W3.** A request that waited is answered in its turn, in the order it came. A `GET` or `HEAD` whose caller has left is dropped. Every other method is carried out, caller or no caller: a page posts the reviewer's last words as its tab closes.
- **W4.** One request a turn of the event loop. A request waits at least one turn, so a goodbye that came with it is seen.
- **W5.** A body is read from the moment the request arrives, if some route will want it. A Host nobody answers, a path with no route, and a signed post that its headers alone refuse are not read. (security)

### A request (`dispatch.ts`)

- **Q1.** The Host decides first, on every listener, before a preflight and before a route:

  | Host | On the API port | On the pages port |
  | --- | --- | --- |
  | a loopback name, any port | every route | every route |
  | `library.lahe.localhost` | the Library's routes only | the Library's routes only |
  | a page name | 400 | the page (SV4b) |
  | `<name>.lahe`, while that is proved | 400 | the page |
  | anything else | 400 `PROTO_BAD_HOST` | the same |

  One log line for each Host and listener, at most 256, with the Host and never the path. (security)
- **Q2.** An address that is no address (`//`, `http://[/x`) is a 400 `PROTO_BAD_REQUEST`. **New (D9).** *Ran:* today it is a 500 "Lahe could not do this just now" and a log line for each.
- **Q3.** Then, in this order: OPTIONS (Q4); a signed route; a command route; a Library route, matched on the raw path; a review route; else 404.
- **Q4. A preflight** is refused for a signed path (401, signed), for a Library path (403), and for an origin that no review and no site has (403). Else 204 with that one origin, never `*`. It lets the browser send; the request itself is checked in full.
- **Q5. A review route:** body, then `auth.check`, then "the page was here" for a client `layer`, then the handler. A body that is no JSON is `null` and is refused after the checks.
- **Q6. A command route:** body, `auth.check`, handler. No answer has a CORS header.
- **Q7. A Library route:** body, `auth.check`, handler. Every answer has the page's policies and no CORS header.
- **Q8. A signed route:** the checks that need only headers; the body; the whole check with the proof; the handler. Every answer is signed, refusals and faults too.
- **Q9. A body over its limit is a 413** `PROTO_TOO_LARGE`, once the limit is passed or the declared length says so. **New (D2).** The limit is 8,388,608 bytes, and 4,096 for a signed route. The rest is read and thrown away, so the caller gets the answer; after 8 MiB more the connection is cut. Exactly the limit is taken. *Ran on the new module:* bodies of 9, 16.7 and 40 MB, declared and not, from Node and from Chromium, each got its 413. Today: `ECONNRESET`.
  - It comes before the token is checked, as today's cut does, and says nothing of the review. An origin that the preflight would let ask may read it. (security)
- **Q10. A body that broke off** is a 400 that nobody hears, and one log line.
- **Q11. A handler that throws** is a 500 that says nothing of why. The reason is in the log. An origin that was checked may read it; for a fault outside a handler, one that the preflight would let ask.

### `health`, and what a page is told of its address (`page-addresses.ts`)

- **H1.** `state_id` goes only to a request with no `Origin`. (security: it never changes, so a website could follow a person by it)
- **H2.** With `?review=` and an `Origin`: `address_known`, and `review_retired` when the review is retired and the address would be good but for that.
- **H3. When the server cannot tell, it says nothing.** An origin `http://<name>.lahe`, while the `.lahe` option is on and not proved: `address_known` is left out. The page then waits and does not say "not registered". **New (D5).** The page's code takes a missing field already (`requests.ts:71`).

### `<name>.lahe` after a start, and after a slow check (`addresses.ts`)

- **N1.** `.lahe` is answered only while it is proved that `.lahe` lookups on this computer reach this server's own name server. (security)
- **N2.** One check with no answer in time changes nothing. Three in a row turn it off. A check that is refuted turns it off at once. **New (D5).** The port-80 forward has this rule already. *Ran:* today one check of more than its limit turns `.lahe` off, and every open `.lahe` page is refused until a later check, 30 s to 5 minutes on.
- **N3. A proof outlives a restart.** When the last `service.json` says that `.lahe` was proved, for the same name-server port, and the resolver file with Lahe's mark is still in place, a new server starts with it proved. The first check, which runs at once, confirms it or turns it off. **New (D5). For the owner (security point 2).** Today every start refuses `.lahe` pages until the first check has ended.

### The timers

- **T1.** All of them, and none keeps the process alive:

  | Timer | Every | Does |
  | --- | --- | --- |
  | the beat | 15 s | T2 |
  | the reply timer | 1 s | SV4c's `startWatching` |
  | the stall clock | 5 s | SV5b1 |
  | the self-stop | 15 s | SV2a. It starts only when the server is ready |
  | the address checks | 5 min; after silence 30 s, 60 s and so on up to 5 min | N2 |

- **T2. A beat** runs these, one after the other: the sweep of the Library's idle sessions; looking at 200 reviews again; `service.json` (T4, new); the icon's rebuild check, only in a server that always runs.
- **T3. Each step is caught by itself.** One that fails is one log line for each reason, and the others run. The next beat runs all of them. While a beat runs, the next one is left out. **New (D3).** *Ran:* today one throw in the second step leaves the flag up, and no step ever runs again. The new module was tried in today's server: 134 old cases pass.
- **T4. `service.json` is mended.** When it is gone, is no JSON, or names a process that is dead, and `state-id` still holds this server's token, it is written again. When it names another live process it is left. **New (D7).** *Ran:* today a torn file stays, and `lahe review`, `library` and `serve --restart` refuse a healthy server until it is restarted by hand.

### Stopping

- **E1.** `close()` can be called more than once and answers one promise. In order: the beat, the self-stop, the stall clock and the summary stop; the modules let go of the folder; the ports close and every connection is ended; requests that already wait are carried out (**new, D8**); what is waiting for `windows.json` and `service.json` is written.
- **E2.** A request whose body is half sent is cut. The page sends its events again, and what had landed comes back as a duplicate. *Ran:* the process was gone 31 ms after the signal.
- **E3.** `SIGTERM`, `SIGINT` and `SIGHUP` all stop it that way. **New (D8) for the last two.** *Ran:* today Ctrl-C ends the process with the holders' last beats unwritten. A second signal while it closes ends it at once.
- **E4.** A signal before the server is ready ends the process as the system does. Nothing is half written: every file is written beside and renamed, or appended.
- **E5.** The server stops itself when quiet or when its folder is gone (SV2a). A handle's `onSelfStop` is called after the ports are closed.
- **E6.** `service.json` stays after a stop. A command reads the port in it and asks.

### The layer's file (`layer-script.ts`)

- **L1.** One `stat` a request; read again when size or time changed. A file that is gone or half written later keeps the last good bytes.
- **L2.** Missing at the start: the error names the file and `npm run build:layer`, and nothing was bound (D1).

### A strange state

| State | Can it be reached | How you know | New |
| --- | --- | --- | --- |
| Killed between two writes | Yes | S1's table | each row is safe |
| The machine slept | Yes | A timer fires late | Windows and self-stop have their allowance (SV5b1, SV2a). The beat runs once. `.lahe`: N2 |
| `service.json` names a process number that another program has now | Yes, after a crash | `started_at` in `health` is not the file's | No signal is sent (B2, X3). The next start writes the file |
| The login item and a command start one at the same time | Yes | S6 | One stays. With the login item, `lahe serve` by hand refuses |
| The menu bar's Stop while a command starts one | Yes | `stopped.json` | Step 2, and the command asks before it starts |
| An old version still running | Yes, after a pull | `service_contract`, and the code's time | B2, X6 |
| Two servers on one folder | Yes (*ran*) | S7 | Refused |
| Full disk | Yes | Log lines are dropped | The server runs and refuses what it cannot store (SV5b). `service.json` is written when there is room (T4) |
| No file handles for a moment | Yes | `EMFILE` | At the start: a `meta.json` is left (SV5b2). The layer's file: L1, or the start fails and frees its ports. In a beat: T3 |
| The start fails after the ports are bound | Yes (*ran*) | `health` says `starting` for ever | S2 |

## A3. Callers

Every use of every export of the two files in `src`, `scripts`, `bin` and `test/helpers`, found by script and read. All go through the forwarders. The calls of `serve` were compiled against A4 with these arguments.

| Caller | Call | Arguments |
| --- | --- | --- |
| `serve.js:330` | `serve(Object.assign({}, parsed.options, { onSelfStop }))` | `port`, `stateDir`, `alwaysOn`, `reviews`, `origins`, and `restart`, which `serve` never read. The new call leaves it out (slice CLI) |
| `test/helpers/service.js` | the file itself, with `LAHE_PORT`, `LAHE_STATE_DIR`, `LAHE_REVIEWS`, `LAHE_ALLOWED_ORIGINS`, `LAHE_REVIEW_SESSIONS`, and `--port` | **Edit:** the path |
| `test/helpers/sites_world.js:59` and 24 unit files | `serve({ port: 0, stateDir, quiet: true, pagesPort: 0, sitesHome, … })` | the seams of `ServeOptions`: `now`, `pidAlive`, `uid`, `schedule`, `launch`, `addresses`, `ipv6Loopback`, `selfStopGraceMs`, `selfStopSweepMs`, `onSelfStop`, `reviewSessions`, `allowInsideCheckout` |
| the same | on the handle: `port`, `pagesPort`, `url`, `dir`, `log`, `reviews`, `catalog`, `sites`, `listeners()`, `addresses()`, `sweepLibrarySessions(at?)`, `checkSelfStop()`, `close()` | `summaryCounters.bodiesRead` in one file: **edit** |
| `scripts/spike_login_item.js:45`, `scripts/measure_*.js` | `serve`, `probeHealth` | the same |
| `status.js:1654`, `session.js:309, 344`, `serve.js:135, 214, 256, 345`, `add.js:609, 648`, `install.js:279, 300`, `review.js:200` | `probeHealth("127.0.0.1", port, { timeoutMs }?)` | `timeoutMs` only in the loops that wait for a start. Slice CLI replaces them all |
| `test/unit/review_write_hardening` 46, 60, 75 | `loadLibrary(file)` | a temp file |
| `serve`'s own parts | `handlerFor(name)(request, deps)` in four places | the whole `RouteRequest`, since SV5b3 |

**Who else reads what it writes.** `service.json`: every command, the menu bar app (`port`, and `pages.port`), `self-stop.ts`, `ready-file.ts`, `test/helpers/service.js` (tokens). `health`: every command, every page, the app.

## A4. Module design

SV1's to SV6's rules hold. `fs`, `net`, `http` and `crypto` are default imports, called through the object. What comes off the disk or the wire is `unknown` until parsed.

Everything below compiled together under the repo's strict settings and passes ESLint. Where a function has no body here, the builder writes it.

Four choices carry the design:

- **`createDispatch` exists before the ports do, and `ready(parts)` completes it.** Today forty closures read variables that are filled in later, and `addresses ? … : …` stands in six places. Here only the dispatch knows the two states.
- **`main.ts` holds the order and nothing else.** One `try` around steps 7 to 15 closes the ports (S2).
- **A body is one of three answers,** `read`, `too-large` or `broken`, and never a thrown error with a flag on it.
- **`about()` answers `known: boolean | null`.** The third answer cannot be left out by accident.

### SV7a

**`src/server/http/request-door.ts`**

```ts
import type { IncomingMessage, ServerResponse } from "node:http";

export interface DoorOptions {
  readonly whileStarting: (req: IncomingMessage, res: ServerResponse) => boolean;
  readonly arriving: (req: IncomingMessage) => void;
}

export interface Door {
  admit(req: IncomingMessage, res: ServerResponse, run: () => void): void;
  open(): void;
  empty(): Promise<void>;
  dropped(): number;
}

interface Waiting {
  readonly req: IncomingMessage;
  readonly res: ServerResponse;
  readonly run: () => void;
  readonly turn: number;
}

function onlyReads(req: IncomingMessage): boolean {
  return req.method === "GET" || req.method === "HEAD";
}

function callerLeft(one: Waiting): boolean {
  return one.res.destroyed || one.req.socket.destroyed;
}

export function createDoor(options: DoorOptions): Door {
  const waiting: Waiting[] = [];
  let isOpen = false;
  let pumping = false;
  let turn = 0;
  let dropped = 0;
  let onEmpty: (() => void)[] = [];

  function pump(): void {
    turn += 1;
    for (let next = waiting[0]; next !== undefined && next.turn < turn; next = waiting[0]) {
      waiting.shift();
      if (onlyReads(next.req) && callerLeft(next)) {
        dropped += 1;
        continue;
      }
      next.run();
      break;
    }
    if (waiting.length > 0) {
      setImmediate(pump);
      return;
    }
    pumping = false;
    const told = onEmpty;
    onEmpty = [];
    for (const tell of told) tell();
  }

  function start(): void {
    if (pumping || !isOpen || waiting.length === 0) return;
    pumping = true;
    setImmediate(pump);
  }

  return {
    admit(req, res, run) {
      if (!isOpen && options.whileStarting(req, res)) return;
      if (!onlyReads(req)) options.arriving(req);
      waiting.push({ req, res, run, turn: turn + 1 });
      start();
    },
    open() {
      isOpen = true;
      start();
    },
    empty() {
      if (!isOpen || waiting.length === 0) return Promise.resolve();
      return new Promise((resolve) => {
        onEmpty.push(resolve);
      });
    },
    dropped: () => dropped
  };
}
```

**`src/server/http/bodies.ts`**

```ts
import type { IncomingMessage } from "node:http";

export const BODY_MAX_BYTES: number = 8 * 1024 * 1024;
export const SUMMARY_BODY_MAX_BYTES: number = 4 * 1024;

export type ReadBody =
  | { readonly state: "read"; readonly bytes: Buffer }
  | { readonly state: "too-large" }
  | { readonly state: "broken"; readonly why: string };

export interface Bodies {
  begin(req: IncomingMessage, limit: number): void;
  of(req: IncomingMessage, limit: number): Promise<ReadBody>;
  begun(): number;
}

function read(req: IncomingMessage, limit: number): Promise<ReadBody> {
  if (req.destroyed) return Promise.resolve({ state: "broken", why: "the connection closed before the body was read" });
  return new Promise((resolve) => {
    let chunks: Buffer[] = [];
    let size = 0;
    if (Number(req.headers["content-length"]) > limit) resolve({ state: "too-large" });
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size <= limit) {
        chunks.push(chunk);
        return;
      }
      chunks = [];
      resolve({ state: "too-large" });
      if (size > limit + BODY_MAX_BYTES) req.destroy();
    });
    req.once("end", () => {
      resolve({ state: "read", bytes: Buffer.concat(chunks) });
    });
    req.once("error", (error) => {
      resolve({ state: "broken", why: error.message });
    });
    req.once("close", () => {
      resolve({ state: "broken", why: "the connection closed before the body was read" });
    });
  });
}

export function createBodies(): Bodies {
  const reading = new WeakMap<IncomingMessage, Promise<ReadBody>>();
  let begun = 0;

  function begin(req: IncomingMessage, limit: number): Promise<ReadBody> {
    const before = reading.get(req);
    if (before !== undefined) return before;
    begun += 1;
    const body = read(req, limit);
    reading.set(req, body);
    return body;
  }

  return {
    begin(req, limit) {
      void begin(req, limit);
    },
    of: begin,
    begun: () => begun
  };
}
```

**`src/server/http/answers.ts`**

```ts
import type { ServerResponse } from "node:http";

export interface JsonAnswer {
  readonly status: number;
  readonly body: unknown;
  readonly origin: string | null;
  readonly requestId: string | null;
}

export function sendJson(res: ServerResponse, answer: JsonAnswer): void;
export function sendScript(res: ServerResponse, script: { readonly contentType: string; readonly text: string }, requestId: string): void;
export function sendLibraryBytes(res: ServerResponse, status: number, contentType: string, bytes: Buffer | string, requestId: string): void;
export function sendLibraryJson(res: ServerResponse, status: number, body: unknown, requestId: string): void;
export function sendSigned(
  res: ServerResponse,
  answer: { readonly status: number; readonly body: unknown; readonly nonce: string; readonly requestId: string },
  secret: string | null
): void;
export function sendPreflight(res: ServerResponse, origin: string): void;
```

`sendJson` sets `Content-Type`, `Cache-Control: no-store`, `Vary: Origin`, the request id, and `Access-Control-Allow-Origin` only for an origin it is given. `sendScript` allows any origin: the layer is public code. `sendLibraryBytes` starts from `securityHeaders()`.

**`src/server/http/page-addresses.ts`**

```ts
import type { Addresses } from "../sites/addresses.ts";
import type { Sites } from "../sites/sites.ts";
import type { Reviews } from "../store/reviews.ts";

export interface AddressAnswer {
  readonly known: boolean | null;
  readonly retired: boolean;
}

export interface PageAddresses {
  siteOriginAllowed(review: string | null | undefined, origin: string): boolean;
  mayAsk(origin: string): boolean;
  readableBy(rawPath: string | undefined, origin: string | undefined): string | null;
  about(review: string, origin: string, known: boolean): AddressAnswer;
}

export function createPageAddresses(options: {
  readonly dir: string;
  readonly reviews: Pick<Reviews, "get" | "isRetired" | "originHeld">;
  readonly sites: Pick<Sites, "get">;
  readonly pagesPort: number;
  readonly addresses: Pick<Addresses, "laheNamesVerified" | "report">;
}): PageAddresses;
```

`siteOriginAllowed` is what `createAuth` is given. `about` gets `known` from `auth.addressKnown` and turns a `false` into `null` by H3.

**`src/server/http/server-request.ts`**

```ts
import type { IncomingMessage, ServerResponse } from "node:http";
import type { HelperLog } from "../store/helper-log.ts";
import type { Auth } from "./auth.ts";
import type { Bodies } from "./bodies.ts";
import type { PageAddresses } from "./page-addresses.ts";
import type { RouteDeps } from "./route-types.ts";

export interface ServerRequest {
  readonly req: IncomingMessage;
  readonly res: ServerResponse;
  readonly url: URL;
  readonly rawPath: string;
  readonly requestId: string;
  readonly origin: string | undefined;
}

export interface RequestParts {
  readonly auth: Auth;
  readonly bodies: Bodies;
  readonly addresses: PageAddresses;
  readonly deps: RouteDeps;
  readonly log: HelperLog;
  readonly cliSecret: () => string | null;
  readonly alwaysOn: boolean;
  readonly stateId: string | null;
}

export function newServerRequest(req: IncomingMessage, res: ServerResponse): ServerRequest | null;
export function parsedBody(bytes: Buffer): unknown;
export function queryOf(url: URL): Readonly<Record<string, string>>;
export function logFault(parts: RequestParts, routeName: string, requestId: string, error: unknown): void;
```

**`src/server/http/preflight.ts`**

```ts
import type { RequestParts, ServerRequest } from "./server-request.ts";

export function answerPreflight(parts: RequestParts, request: ServerRequest): void;
```

**`src/server/http/review-requests.ts`**

```ts
import type { ReviewRouteName } from "../../contract/routes.ts";
import type { RequestParts, ServerRequest } from "./server-request.ts";

export function answerReviewRoute(parts: RequestParts, request: ServerRequest, routeName: ReviewRouteName): Promise<void>;
```

**`src/server/http/command-requests.ts`**

```ts
import type { SiteRouteName } from "../../contract/routes.ts";
import type { RequestParts, ServerRequest } from "./server-request.ts";

export function answerCommandRoute(parts: RequestParts, request: ServerRequest, routeName: SiteRouteName): Promise<void>;
```

**`src/server/http/library-requests.ts`**

```ts
import type { LibraryMatch } from "./route-match.ts";
import type { RequestParts, ServerRequest } from "./server-request.ts";

export function answerLibraryRoute(parts: RequestParts, request: ServerRequest, match: LibraryMatch): Promise<void>;
```

**`src/server/http/signed-requests.ts`**

```ts
import type { SummaryRouteName } from "../../contract/routes.ts";
import type { RequestParts, ServerRequest } from "./server-request.ts";

export function answerSignedRoute(parts: RequestParts, request: ServerRequest, routeName: SummaryRouteName): Promise<void>;
```

**`src/server/http/dispatch.ts`**

```ts
import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";
import type { Door } from "./request-door.ts";
import type { RequestParts } from "./server-request.ts";
import type { ListenerKind } from "../system/listeners.ts";
import type { HelperLog } from "../store/helper-log.ts";

export interface StartingHealth {
  readonly version: string;
  readonly startedAt: string;
  readonly alwaysOn: boolean;
  readonly stateId: string | null;
}

export interface DispatchParts extends RequestParts {
  readonly pages: { handle(req: IncomingMessage, res: ServerResponse, siteName: string): void };
}

export interface Dispatch {
  readonly door: Door;
  answer(kind: ListenerKind): RequestListener;
  ready(parts: DispatchParts): void;
}

export function createDispatch(options: {
  readonly log: HelperLog;
  readonly starting: StartingHealth;
  readonly pagesPort: () => number | null;
  readonly laheNames: () => boolean;
  readonly beforeEach: () => void;
}): Dispatch;
```

### SV7b

**`src/server/system/listeners.ts`**

```ts
import type { RequestListener, Server } from "node:http";
import type { HelperLog } from "../store/helper-log.ts";

export type ListenerKind = "api" | "pages";

export interface Bound {
  readonly port: number;
  readonly pagesPort: number;
}

export interface ListenerAddress {
  readonly kind: ListenerKind;
  readonly address: string;
  readonly port: number;
}

export class PortTaken extends Error {
  readonly code: string;
  readonly pagesPort: number | null;
  constructor(message: string, code: string, pagesPort: number | null) {
    super(message);
    this.code = code;
    this.pagesPort = pagesPort;
  }
}

export interface ListenersOptions {
  readonly host: string;
  readonly port: number;
  readonly pagesPort: number;
  readonly ipv6Loopback?: string | undefined;
  readonly answer: (kind: ListenerKind) => RequestListener;
  readonly log: HelperLog;
}

export interface Listeners {
  bind(): Promise<Bound>;
  servers(kind: ListenerKind): readonly Server[];
  addresses(): readonly ListenerAddress[];
  close(): Promise<void>;
}

export function createListeners(options: ListenersOptions): Listeners;
```

**`src/server/system/pages-port.ts`**

```ts
export function pagesPortFrom(options: { readonly pagesPort?: number | undefined; readonly port?: number | undefined }): number;
export function configuredPagesPort(env?: Readonly<Record<string, string | undefined>>): number;
```

**`src/server/system/one-server.ts`**

```ts
export interface OtherServer {
  readonly port: number;
  readonly pid: number;
}

export function otherServerOf(dir: string, stateId: string | null, port: number): Promise<OtherServer | null>;
```

**`src/server/system/beat.ts`**

```ts
import type { HelperLog } from "../store/helper-log.ts";

export interface BeatStep {
  readonly name: string;
  readonly run: () => unknown;
}

export interface Beat {
  start(): void;
  tick(): Promise<void>;
  stop(): void;
}

export interface BeatOptions {
  readonly steps: readonly BeatStep[];
  readonly log: HelperLog;
  readonly everyMs: number;
  readonly schedule?: ((run: () => Promise<void>, everyMs: number) => unknown) | undefined;
}

export function createBeat(options: BeatOptions): Beat {
  const said = new Map<string, string>();
  let running: Promise<void> | null = null;
  let timer: NodeJS.Timeout | null = null;

  async function runStep(step: BeatStep): Promise<void> {
    try {
      await step.run();
      said.delete(step.name);
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      if (said.get(step.name) !== why) options.log.helperLog(step.name + " failed: " + why);
      said.set(step.name, why);
    }
  }

  async function runAll(): Promise<void> {
    for (const step of options.steps) await runStep(step);
  }

  function tick(): Promise<void> {
    running ??= runAll().finally(() => {
      running = null;
    });
    return running;
  }

  return {
    start() {
      if (options.schedule !== undefined) options.schedule(tick, options.everyMs);
      else {
        timer ??= setInterval(() => {
          void tick();
        }, options.everyMs).unref();
      }
    },
    tick,
    stop() {
      if (timer !== null) clearInterval(timer);
      timer = null;
    }
  };
}
```

**`src/server/system/health-probe.ts`**

```ts
export const HEALTH_PROBE_TIMEOUT_MS = 5000;

export interface Health {
  readonly ok: true;
  readonly version?: unknown;
  readonly api?: unknown;
  readonly service_contract?: unknown;
  readonly started_at?: unknown;
  readonly catalog_seen_at?: unknown;
  readonly always_on?: unknown;
  readonly state_id?: unknown;
}

export function probeHealth(host: string, port: number, options?: { readonly timeoutMs?: number | undefined }): Promise<Health | null>;
```

**`src/server/http/layer-script.ts`**

```ts
export interface LayerScript {
  readonly path: string;
  readonly source: string;
  readonly bytes: number;
}

export function loadLibrary(file?: string): LayerScript;
```

**`src/server/store/ready-reading.ts`**

```ts
import fs from "node:fs";
import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { readyPath } from "./state-dir.ts";

export interface ReadyPages {
  readonly port: number;
  readonly printed_port: number;
  readonly printed_ending: string | null;
  readonly printed_ending_reason: string | null;
  readonly port_free: JsonObject;
  readonly lahe_names: JsonObject;
}
export interface Ready {
  readonly port: number;
  readonly pid: number;
  readonly started_at: string;
  readonly service_contract: number;
  readonly always_on: boolean;
  readonly pages: ReadyPages | null;
  readonly install: { readonly system: string; readonly label: string } | null;
}
export type FoundReady =
  | { readonly state: "read"; readonly value: Ready }
  | { readonly state: "none" }
  | { readonly state: "damaged" }
  | { readonly state: "unreadable"; readonly why: string };

const NOTHING: JsonObject = {};

function textOr(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

function pagesOf(value: unknown): ReadyPages | null {
  if (!isJsonObject(value) || typeof value["port"] !== "number") return null;
  const { port, printed_port: printed, port_free: portFree, lahe_names: names } = value;
  return {
    port,
    printed_port: typeof printed === "number" ? printed : port,
    printed_ending: textOr(value["printed_ending"]),
    printed_ending_reason: textOr(value["printed_ending_reason"]),
    port_free: isJsonObject(portFree) ? portFree : NOTHING,
    lahe_names: isJsonObject(names) ? names : NOTHING
  };
}

function readyOf(value: unknown): Ready | null {
  if (!isJsonObject(value)) return null;
  const { port, pid, started_at: startedAt, service_contract: contract, install } = value;
  if (typeof port !== "number" || typeof pid !== "number" || typeof startedAt !== "string") return null;
  const system = isJsonObject(install) ? textOr(install["system"]) : null;
  const label = isJsonObject(install) ? textOr(install["label"]) : null;
  return {
    port,
    pid,
    started_at: startedAt,
    service_contract: typeof contract === "number" ? contract : 0,
    always_on: value["always_on"] === true,
    pages: pagesOf(value["pages"]),
    install: system === null ? null : { system, label: label ?? "" }
  };
}

export function findReady(dir: string): FoundReady {
  let text: string;
  try {
    text = fs.readFileSync(readyPath(dir), "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return { state: "none" };
    return { state: "unreadable", why: error instanceof Error ? error.message : String(error) };
  }
  try {
    const value = readyOf(JSON.parse(text));
    return value === null ? { state: "damaged" } : { state: "read", value };
  } catch {
    return { state: "damaged" };
  }
}

export function readyOrNull(dir: string): Ready | null {
  const found = findReady(dir);
  return found.state === "read" ? found.value : null;
}
```

**`src/server/loading.ts`**

```ts
import type { Sites } from "./sites/sites.ts";
import type { Reviews } from "./store/reviews.ts";
import type { OldServerRecord } from "./library/site-plan.ts";

export const LOAD_SLICE = 50;

export interface OldServersFound {
  readonly records: readonly OldServerRecord[];
  readonly held: ReadonlyMap<string, unknown>;
}

export function loadEverything(options: { readonly dir: string; readonly reviews: Reviews; readonly sites: Sites }): Promise<OldServersFound>;
```

**`src/server/ready-report.ts`**

```ts
import type { Addresses } from "./sites/addresses.ts";
import type { JsonObject } from "../contract/json-object.ts";
import type { ReadyDetails } from "./store/ready-file.ts";
import type { Bound } from "./system/listeners.ts";

export interface PagesReport {
  readonly mode: "sites";
  readonly port: number;
  readonly printed_ending: string;
  readonly printed_ending_reason: string;
  readonly port_free: { readonly on: boolean; readonly verified: boolean; readonly reason: string | null };
  readonly lahe_names: { readonly on: boolean; readonly verified: boolean; readonly reason: string | null };
  readonly printed_port: number;
}

export function pagesReport(bound: Bound, addresses: Addresses): PagesReport;
export function readyDetails(options: {
  readonly bound: Bound;
  readonly addresses: Addresses;
  readonly startedAt: string;
  readonly alwaysOn: boolean;
  readonly installed: JsonObject | null;
}): ReadyDetails;
export function startLines(details: ReadyDetails, options: { readonly dir: string; readonly host: string; readonly reviews: readonly string[] }): readonly string[];
```

**`src/server/server-parts.ts`**

```ts
import type { LayerScript } from "./http/layer-script.ts";
import type { DispatchParts } from "./http/dispatch.ts";
import type { AddressOptions, Addresses } from "./sites/addresses.ts";
import type { Sites } from "./sites/sites.ts";
import type { EventLog } from "./store/event-log.ts";
import type { Reviews } from "./store/reviews.ts";
import type { CatalogState } from "./http/catalog-check.ts";
import type { SessionStore } from "./sessions/agent-sessions.ts";
import type { Bound } from "./system/listeners.ts";

export interface PartSeams {
  readonly now?: (() => number) | undefined;
  readonly pidAlive?: ((pid: unknown) => boolean) | undefined;
  readonly uid?: number | null | undefined;
}

export interface Loaded {
  readonly dir: string;
  readonly log: EventLog;
  readonly reviews: Reviews;
  readonly sites: Sites;
  readonly script: LayerScript;
  readonly bound: Bound;
  readonly addresses: Addresses;
  readonly version: string;
  readonly startedAt: string;
  readonly alwaysOn: boolean;
  readonly stateId: string | null;
}

export interface ServerParts {
  readonly requests: DispatchParts;
  readonly catalog: CatalogState;
  readonly agentSessions: SessionStore;
  sweepLibrarySessions(atMs?: number): Promise<unknown>;
  warm(): Promise<unknown>;
  stop(): void;
}

export type AddressSeams = Partial<AddressOptions>;

export function createServerParts(loaded: Loaded, seams: PartSeams): ServerParts;
```

**`src/server/main.ts`**

```ts
import type { ListenerAddress } from "./system/listeners.ts";
import type { AddressSeams, PartSeams } from "./server-parts.ts";
import type { CatalogState } from "./http/catalog-check.ts";
import type { Addresses } from "./sites/addresses.ts";
import type { Sites } from "./sites/sites.ts";
import type { EventLog } from "./store/event-log.ts";
import type { Reviews } from "./store/reviews.ts";
import type { StopReason } from "./system/self-stop.ts";

export { HEALTH_PROBE_TIMEOUT_MS, probeHealth } from "./system/health-probe.ts";
export { loadLibrary } from "./http/layer-script.ts";
export { pagesPortFrom } from "./system/pages-port.ts";
export { BODY_MAX_BYTES as MAX_BODY_BYTES } from "./http/bodies.ts";

export const VERSION: string;

export interface ServeOptions extends PartSeams {
  readonly host?: string | undefined;
  readonly port?: number | undefined;
  readonly pagesPort?: number | undefined;
  readonly stateDir?: string | undefined;
  readonly allowInsideCheckout?: boolean | undefined;
  readonly alwaysOn?: boolean | undefined;
  readonly reviews?: readonly string[] | undefined;
  readonly origins?: readonly string[] | undefined;
  readonly quiet?: boolean | undefined;
  readonly onSelfStop?: ((reason: StopReason) => void) | undefined;
  readonly reviewSessions?: Readonly<Partial<Record<string, string>>> | null | undefined;
  readonly sitesHome?: string | undefined;
  readonly ipv6Loopback?: string | undefined;
  readonly schedule?: ((run: () => Promise<void>, everyMs: number) => unknown) | undefined;
  readonly launch?: { readonly env?: Readonly<Record<string, string | undefined>>; readonly ppid?: number } | undefined;
  readonly addresses?: AddressSeams | undefined;
  readonly selfStopGraceMs?: number | undefined;
  readonly selfStopSweepMs?: number | undefined;
}

export interface RunningServer {
  readonly port: number;
  readonly pagesPort: number;
  readonly host: string;
  readonly url: string;
  readonly dir: string;
  readonly log: EventLog;
  readonly reviews: Reviews;
  readonly catalog: CatalogState;
  readonly sites: Sites;
  listeners(): readonly ListenerAddress[];
  addresses(): Addresses;
  sweepLibrarySessions(atMs?: number): Promise<unknown>;
  bodiesBegun(): number;
  checkSelfStop(): StopReason | null;
  close(): Promise<void>;
}

export function serve(options?: ServeOptions): Promise<RunningServer>;
```

`serve`, in outline. The numbers are S1's.

```ts
export async function serve(options: ServeOptions = {}): Promise<RunningServer> {
  const dir = stateDirOf(options);                                 // 1
  const start = whoStarts(dir, options);                           // 2: refuses while the Stop holds
  const script = loadLibrary();                                    // 3
  await refuseBesideAnother(dir, options);                         // 4
  ensureDir(dir);                                                  // 5
  const dispatch = createDispatch({ … });
  const listeners = createListeners({ answer: dispatch.answer, … });
  const bound = await listeners.bind();                            // 6: closes its own on a failure
  try {
    const running = await becomeReady(dispatch, listeners, bound); // 7 to 15
    afterReady(running);                                           // 16
    return running;
  } catch (error) {
    release(dir);
    await listeners.close();
    throw error;
  }
}
```

The comments are for this page: the lint allows none in the file.

**`src/server/direct-start.ts`**

```ts
import type { ServeOptions } from "./main.ts";

export function optionsFrom(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): ServeOptions;
export function startFromEnvironment(): Promise<void>;
```

`direct-start.ts` ends with `if (import.meta.main) void startFromEnvironment();`. `import.meta.main` is in Node from 24.2. It keeps the lease of a test's worker: when the channel to the parent closes, the server closes.

### Checks on strings that become types

| Today | Becomes |
| --- | --- |
| `err.code === "BODY_TOO_LARGE"`, `{ tooLarge: true }`, a rejected promise | `ReadBody` |
| `err.pagesPort` put on a plain `Error` | `PortTaken` |
| `addresses ? addresses.printedPort() : boundPagesPort` in six places | `Bound`, and one `Addresses` made before anything asks |
| `outcome.error`, `outcome.raw`, `outcome.catalogRaw`, or none | `Outcome` (SV5b3), one `switch` in each kind |
| `opts` with seams found by reading | `ServeOptions` |

## A5. Security

The rules are D11 (every request proves itself), D12 (page text is data) and the path rules of the original architecture. **No check is weakened, moved or merged, but for point 2 below, which is the owner's.**

### The order of the checks before a handler runs

Read from the code, and each refusal seen.

| # | Review route | Library route | Command route | Signed route |
| --- | --- | --- | --- | --- |
| 1 | Host's family (Q1): 400 | the same | the same | the same |
| 2 | route exists: 404 | the same | the same | the same |
| 3 | | | | headers alone: loopback Host; no `Sec-Fetch-*`; no `Origin` (`summary.open`); no raw secret; JSON: 401 |
| 4 | body's limit: 413 | the same | the same | 413, signed |
| 5 | loopback Host: 400 | Host is this server's own, with its port: 400 | loopback Host: 400 | step 3 again |
| 6 | `x-lahe-client` is `layer` or `cli`: 400 | `Sec-Fetch-Site`: 403 | no `Origin`: 403 | a proof is there |
| 7 | JSON by its type: 415 | `x-lahe-client` is `catalog`: 400 | `x-lahe-client` is `cli`: 400 | a secret is there |
| 8 | the review is known: 404 | JSON by its type: 415 | JSON by its type: 415 | not signed before the server started |
| 9 | the token: 401 | the token: 401 | the CLI secret: 401 | within the time window |
| 10 | the origin is the review's, or a site it answers on: 403 | the exact `Origin`: 403 | | the signature |
| 11 | `review.write`: no `Sec-Fetch-Site`: 403 (SV5b3) | | | the nonce is new |

`health` and `library.get` stop after 5. While the server starts, only W1 is answered.

### Who can do what

| Who | Can | Cannot |
| --- | --- | --- |
| A page under review | all that its review's token opens. Its scripts can read that token: D11's stated remainder | another review, the Library, a command's route, `review.write` |
| Another site in the browser | send a request to this computer. It gets no answer it may read, but for `health` with no review data, and the layer's file | learn whether a review id is real; follow a person by `state_id`; reach the Library, by a preflight or without one |
| Another person's account on the computer | connect to the ports, load a page and read that page's token (`lahe install` warns of it) | read the state folder: folders are 700, files 600. Use a command's route or the Library |
| Another program on the port, while the server is down | be asked by a command. It gets the CLI secret (`LAHE-cli-secret-signed-proof`) and, from `review.read`, a review's token | make `lahe add` write a token into a page: B2, X4 |
| A name that points to this computer (DNS rebinding) | arrive with a foreign Host | pass Q1 |

**Never printed or logged:** a review's token, the CLI secret, the Library token, a proof. A log line of a refusal names the route, the check, the origin and the request id. `service.json` holds tokens and is 600.

### For the owner

| # | Change | Looser or tighter | Recommendation |
| --- | --- | --- | --- |
| 1 (D2) | A body over the limit is answered, and a registered origin may read it. Up to 8 MiB more are read and thrown away before the cut | Looser by one answer | **Yes** |
| 2 (D5, N3) | A new server believes the last one's proof of `.lahe`, until its own first check, at most 15 s later, or 30 s with the port-80 forward. A stranger gains only if `.lahe` was sent elsewhere while the server was down and Lahe's marked file was left in place. On a Mac that takes the admin password. On Linux it also happens when the computer stops using systemd-resolved | Looser, for seconds | **Yes.** It is a commit of its own. Refused: every restart says "not registered" on `.lahe` pages for some seconds |
| 3 (D5, N2) | `.lahe` goes off after three silent checks, not one | Looser, in time | Yes: the port-80 forward does so |
| 4 (D5, H3) | `health` says nothing in place of "not registered" when it cannot tell | Neither | Yes |
| 5 (D6) | A second server on a folder refuses | Tighter | Yes |

### Each check, and a way to show that its test can fail

35 changes were made in copies of today's `index.js` and `request_door.js`, and 11 unit files run (95 cases); two more files for two of them. 21 made a case fail. **Two of the others are held elsewhere, and 12 by nothing I ran:** marked **new**. The builder makes each change in the new module, sees the test fail, puts it back, and hands back this table.

| Check | Protects | Test | The change that must fail it |
| --- | --- | --- | --- |
| Nothing but `health` is answered before the start is over (W2) | wrong answers | `helper_starting` 94 | open the door at once |
| W1: no query; no `Origin`; a loopback Host | "not registered" said too early; `state_id` | **new**, one for each | drop each |
| The Library's name reaches the Library only (Q1) | the API from another origin | `summary_routes` 169 | let it through |
| A page name is not answered on the API port (Q1) | a page's token on a second origin | **new**: the Host with the pages port, sent to the API port. `sites_dispatch` 51 sends the API's port and stays green | drop `listener === "pages"` |
| `.lahe` only when proved (N1) | a page at a name somebody else answers | **new** at the server: a page, and a post with that `Origin` | say `true` |
| One line for a refused Host, 256 in all (Q1) | the disk | **new**: 300 Hosts, 257 lines | a line each |
| No preflight for a Library path (Q4) | the Library's token | `catalog_auth` 345 | approve |
| No preflight for a strange origin (Q4) | every review | `sites_binding` V24 | approve |
| No preflight for a signed path (Q4) | the menu bar | `summary_routes` 214 | approve |
| A signed post's body is not read before its headers pass (W5) | memory | `summary_routes` 321 | read it |
| Its limit of 4 KiB | the same | `summary_routes` 321 (it times out) | no limit |
| The headers of a signed request, before and with the proof (Q8) | a page that signs nothing | `summary_routes` 118, 154, 164 | drop each |
| Every signed answer is signed | a squatter's answer | `summary_routes` 107 and 12 more | drop it |
| The 8 MiB limit (Q9) | memory | **new**: 8,388,608 is taken, one more is a 413, with and without a declared length | no limit |
| `auth.check` on a review route | everything | `catalog_auth` 378, `health_address` 47, four more | skip it |
| the same on a command route | | `review_retire`, `sites_binding` V22 | skip it |
| the same on a Library route | | `catalog_auth` 218 and five more | skip it |
| `state_id` never goes to a page (H1) | following a person | `always_on` 419 (not among my 11 files) | send it always |
| Only the review's own page hears "retired" (H2) | which ids are real | `health_address` 90 | tell all |
| `address_known` is the real check's answer (H2) | a false "all is well" | `health_address` 47, 67, 77 | say `true` |
| A 500 says nothing of why (Q11) | paths | `helper_full_disk` 179 | add the message |
| Only an origin that may ask reads a fault (Q11) | another site | `helper_full_disk` 204 | any origin |
| A refusal carries no CORS header (Q5) | a page trying tokens | **new**: 401, 403, 404, each without the header | echo the origin |
| No CORS header on a command route (Q6) | the same | **new** | `*` |
| The Library's policies on every answer (Q7) | framing | `catalog_auth` 437, 469 | leave them out |
| The Library's path is matched raw (Q3) | an asset name that becomes a route | **new** at the server. SV5b3 has it for the function | match the parsed path |
| `no-store` on every JSON answer | records in a cache | **new** | drop it |
| The secret is read again when its file moved | a replaced secret | `summary_routes` 449 | keep the first |
| Only `127.0.0.1` and `::1` are bound (S1) | the network | `sites_dispatch` 174 | `0.0.0.0` |
| A taken `::1` stops the start (S5) | a browser that tries `::1` first | `ipv6_twin_taken` 48, 59: skipped on a machine with no IPv6 | go on |
| The Stop hold (S1, 2) | the person's choice | `stop_holds` | do not ask |
| The review's id comes from the address, then the body | one meaning for a request | **new**: two ids, the address wins | the body first |

**Read, and not changed:** the Library's token is new with each start and is in memory only. `cli-secret` that cannot be read is made again (SV3b's D12 is not in).

## A6. Cost

*Ran:* every synchronous `fs` call counted in a real server, with made-up folders. "Looks" are stats of every kind. A folder of 500 reviews has 60 sessions, one of 5,000 has 600.

| What | 500 | 5,000 | Grows with | New |
| --- | --- | --- | --- | --- |
| The start | 813 reads, 4,350 looks | **5,313 reads, 31,890 looks**, 1.2 s of processor | reviews: each `meta.json` once | the same: every answer depends on them |
| `service.json` | 103 KB | **1.02 MB**, for each new review | the same | the same until CLI's last part drops the list: then about 1 KB |
| 20 `health` | 0, 0 | 0, 0 | nothing | the same |
| 16 s with nobody there | 206 reads, 1,504 looks | 782 reads, 3,700 looks | sessions (the sweep), 200 reviews in turn | SV6b takes the sweep's share. T4 adds one read |
| A new review asked about | 16 reads, 38 looks | 52 reads, 74 looks | nothing | the same |

About 700 of the reads of a start are the program's own files.

**Pin in tests**, by counting: a start with 300 reviews reads 300 `meta.json` and no log; its longest turn does not grow (`helper_starting` 140 has it); a beat with nothing changed writes nothing; `health` touches no file.

## A7. Tests

### Old cases, accounted for

81 unit files with 833 cases start a server in the test's own process or as a program, most as a fixture. Only these touch what moves. Every other case stays as it is, through the forwarders: a pinned case that fails is a bug in the slice.

| Old file (cases) | Moves | Stays |
| --- | --- | --- |
| `helper_starting` (7) | 245, 266 to `http/request-door` | 94, 140, 154, 205, 217: a real server |
| `review_write_hardening` (3) | 46, 60, 75 to `http/layer-script` | |
| `pages_port_choice` (3) | 26, 31, 38 to `system/pages-port` | |

New files are under `test/unit/server/`, `.test.ts`. Eight cases move, none is dropped.

**Stayed cases that change:**

| Case | Edit |
| --- | --- |
| `summary_routes` 321 | `bodiesBegun()` for `summaryCounters.bodiesRead` |
| `harness_service` 298 | the harness's new path |
| `library_session_autoclose`, `catalog_routes` 455, `menubar` 13 | none expected: `schedule(run, ms)` is called as `setInterval` is. *Tried:* they pass |
| `catalog_lifetime` 107, `catalog_auth` 610, `catalog_routes` 373 | read `catalog_seen_at` after the answer has arrived, which they do |
| `contract/failures.test.ts`, `protocol.test.ts` | the row `PROTO_TOO_LARGE` |

### New cases

The rows marked **new** in A5, and:

| File | Case |
| --- | --- |
| `server_start_fails.test.js` | The layer's file missing, `cli-secret` a folder, the name server failing, a review folder that cannot be listed: each time `serve` rejects, both ports are free, and `lahe serve` as a program exits 1 within 2 s (D1). Seen to fail first |
| `system/listeners` | Each row of S5; a failure at the third port closes the first two |
| `system/one-server` | The file names: nothing; a dead process; a live process on the same port; another port that answers with this id, with another id, with "starting", with nothing for 2 s (D6) |
| `system/beat` | A step that throws, one that rejects, one that hangs while a second tick comes, a reason that changes; what is logged (D3) |
| `http/bodies` | Each side of the limit, declared and not, a lie in `content-length`, broken off, gone before it was asked for (D2). An early answer reaches a caller that is still sending |
| `http/dispatch` | Every pair of Host and listener of Q1. `//`, `http://[/x`, 70,000 characters (D9) |
| `http/library-requests` | A list whose caller left before the answer: not seen (D4) |
| `http/page-addresses` | `about` with the option off, on and proved, on and not proved, for a `.lahe` origin and another (H3) |
| `sites/addresses` | One, two and three silences; a refutation after one (D5). A proof from `service.json`: another port, the resolver file gone, without its mark |
| `store/ready-file` | `mend`: torn, missing, a dead pid, a live one, `state-id` gone (D7) |
| `server_stop.test.js` | `SIGINT` and `SIGHUP`: `windows.json` has the last beat. A post that waited is on disk after `close()` (D8) |

**Traps**

- Never wait for a timer: `tick`, `mend`, `verifyNow` are called by hand.
- A server started in the test's process shares `process.pid` with it. Use a real process for D6 and D7.
- `import.meta.main` is false in a file that is required: the harness must spawn `direct-start.ts`.
- Stop each real server by the pid in its own `service.json`. Count `ps -axo command | grep -c "[l]ahe.js serve"` before and after. **A test run that is stopped leaves its server behind:** it happened twice while this spec was written.

### Browser specs

By name, in Chromium, on a bundle built from the branch. Put `dist/` back with `git checkout -- dist/`.

| Part | Specs |
| --- | --- |
| SV7a | `page_messages`, `graceful_failure`, `status_truth`, `helper_restart_holds`, `file_origin`, `csp_refusal`, `catalog_page`, `catalog_cross_site`, `library_stable_address`, `menubar_summary`, `stable_addresses_sites`, `serve_time_inject` |
| SV7b | `helper_restart_holds`, `reload_claim`, `rail_durability`, `r10_offline_fallback`, `stable_addresses_lifetime`, `stable_addresses_mappers`, `always_on_stale_replace`, `helper_contract_layer`, `catalog_library`, `ac4_probe` |

Nothing is drawn differently, so no screenshot is needed. Each part ends with `npm run gate:unit`.

## A8. Old against new

A script outside the repo. The old side is a copy of the commit the part started from. Both sides get the same input, one clock where there is a seam, their own state folder, port 0.

| Part | What | Input | Must be equal |
| --- | --- | --- | --- |
| a | Requests | A real server on each side. 2,000 random ones: every route and method, twelve Hosts, each header right, wrong, missing, doubled and empty, `Origin` from eight kinds, bodies of every kind and of the limit's two sides, raw paths with `..`, `%2e`, `//`, 20 at a time; two reviews, one retired | Status, every header but the request id and the date, the bytes of the body. Then `helper.log` but for times and ids. Expected: D2, D4, D9 |
| b | Starts | 60 made-up folders: 0 to 300 reviews, damaged and missing files, old records, a torn `service.json`, `install.json` with and without the options, a Stop marker | Every file afterwards but for times and random ids; `helper.log`; exit code and output of `lahe serve`. Expected: D1, D5 to D7 |
| b | Requests during a start | 50 requests of 10 kinds, sent as the port opens | The answers and their order |
| b | Stops | A signal at 40 random moments while two pages post | Every event that was answered is in the log. `windows.json` parses |

**Show that it can fail.** Leave `Vary` out; read the body's review id first; write `service.json` before the sites are read. Hand back the counts and the stops.

## A9. Deliberate differences

| # | What changes | Noticed? | If refused |
| --- | --- | --- | --- |
| **SV7a** | | | |
| D2 | A body over the limit gets a 413. Shown | By a page or a tool that sends one. Lahe's own page never does | cut it, as today |
| D4 | The Library counts as seen when its answer has gone out, not before | No. A server is not kept up by a list that nobody got | mark it in the handler |
| D9 | An address that is none is a 400. Shown | No | 500 |
| **SV7b** | | | |
| D1 | A start that fails ends, and frees its ports. Shown | **By everyone, then:** `lahe` says why, in place of waiting for ever | no good way |
| D3 | One failed step ends no other. Shown, and tried | **By the person, then:** the icon goes on being rebuilt, idle sessions go on being closed | no good way |
| D5 | `.lahe`: three silences, a proof that outlives a restart, and no "not registered" while it cannot be told. The first shown | **By the reviewer** at a `.lahe` address | each by itself; section A5 |
| D6 | One server for each state folder. Shown | By somebody who starts two | let them run |
| D7 | `service.json` is mended. Shown | **By an agent, then:** the command works at the next try | say so in the command only |
| D8 | Ctrl-C and a closed terminal stop it as `SIGTERM` does; posts that waited are stored first. Shown | No | |

### Wording that changes, for the owner

| Where | Today | New |
| --- | --- | --- |
| `PROTO_TOO_LARGE` | (none: the connection is cut) | This is too large for Lahe to take. |
| Its remedy | | Send it in smaller pieces. |
| `lahe serve`, D6 | (starts, or "the pages port 1483 is taken by another program") | the helper for this state folder is already running on port N, so a second one was not started: two would write the same files |
| `helper.log`, D7 | | service.json was `<torn, missing, naming a process that is gone>`, so it was written again |
| `helper.log`, D3 | Library sweep failed: `<why>`, at every beat | the same, once for each reason |

## A10. Slow, and not broken

"Slow" is a processor load of 50 to 90.

| Limit | What it does | When the machine is slow | Verdict |
| --- | --- | --- | --- |
| none | the start | Seconds become a minute. `health` answers `starting` between slices | Kept. The commands must not give up on it (X5) |
| 1 s | D6's question to another server | No answer: the start goes on | New. Never blocks a start |
| 15 s | one check of an address | No answer: N2 | The limit is kept; one silence no longer counts |
| 30 s to 5 min | the next check after a silence | Later | Kept |
| 15 s | the beat | Later. One at a time | Kept |
| 15 s, four of them | the self-stop's sign of a sleep | A late timer reads as a wake and starts the two minutes again: it stops later, never sooner | Kept |
| 8 MiB | a body | Not time | Kept |
| 300 s | Node's own limit for a whole request (`requestTimeout`) | A request that waits at the door while the server starts has been received, so it does not count | Kept |
| 5 s | an idle connection (`keepAliveTimeout`) | A caller that uses it again at that instant gets a reset and asks again | Kept. `LAHE-menubar-connection-reuse` |

### Every false statement when everything is up

| # | Says | When it is false | Slowness alone? | New |
| --- | --- | --- | --- | --- |
| 1 | "This page isn't registered", at `<name>.lahe` | One slow name check (*ran*) | **Yes** | After three (D5) |
| 2 | the same | From a restart until the first check has ended | **Yes** | Gone, unless the last server never proved it (D5) |
| 3 | `starting` | After a start that failed (*ran*) | No | Gone (D1) |
| 4 | "The request was malformed" and a cut connection | A body that is too large (*ran*) | No | Gone (D2) |
| 5 | "the pages port N is taken by another program" | It is Lahe's own server, of the same folder | No | Gone (D6). Of another folder: stands |
| 6 | "Lahe could not do this just now" | The address was no address (*ran*) | No | Gone (D9) |
| 7 | `catalog_seen_at` | The list never reached the page | Yes | Gone (D4) |
| 8 | `service.json` names a process | It is gone, or the file is torn (*ran*) | No | For up to 15 s (D7) |

## A11. Order of work

Each step is test first, and committed when its own tests pass.

**SV7a: a request.** *In between:* `index.js` starts, listens and stops as today, and calls `createDispatch`.

1. `request-door.ts` and `bodies.ts` from A4, with their cases; `PROTO_TOO_LARGE` (D2)
2. `answers.ts`, `cli-secret.ts`'s held secret, `page-addresses.ts` with today's rule (H3 comes in b)
3. `server-request.ts`, `preflight.ts`, the four `*-requests.ts`; D4; D9
4. `dispatch.ts`; `index.js` over it; the forwarder of the door; the comparison
5. A5's rows; docs; browser specs; hand-back

**SV7b: the start and the stop.**

1. `beat.ts` from A4 (D3); `pages-port.ts`, `layer-script.ts`, `health-probe.ts`; `ready-reading.ts` from A4; `mend` (D7)
2. `listeners.ts`, `loading.ts`, `ready-report.ts`, `server-parts.ts`
3. `main.ts` with S1's order and S2; `one-server.ts` (D6); the signals in `serve.js` (D8)
4. `direct-start.ts`, the harness, the forwarder; the comparison
5. `addresses.ts`: N2, H3; then N3, alone, as the last code commit
6. A5's rows; docs; browser specs; hand-back

**Linux with Chromium is enough to build both.** For the Mac, at the checkpoint: the login item starts it at login and after a kill; the menu bar app reads it; port 80; a page at a `.lahe` address through a restart; `::1` (`ipv6_twin_taken` is skipped where there is none); a sleep and a wake. For Windows: nothing new. Windows has no `SIGHUP` from another program and ends a task without a signal, so the last beats of the holders can be lost there, as today.

**Security review:** `dispatch`, `bodies`, `page-addresses`, `preflight`, the four `*-requests`, `listeners`, N3.

## A12. Docs

### File headers

| File | `read-when` |
| --- | --- |
| `src/server/http/request-door.ts` | Changing what happens to a request before its handler runs: while the server is starting, when many wait, or when its caller has left. |
| `src/server/http/bodies.ts` | Changing how a request's body is read, how large one may be, or what a caller hears when it is too large. |
| `src/server/http/answers.ts` | Changing the headers of the server's answers, or which answers a page may read. |
| `src/server/http/page-addresses.ts` | Changing which page addresses count as a review's own, or when a page is told that its address is not registered. |
| `src/server/http/server-request.ts` | Changing what the request handling is given: the checks, the bodies, the answers a fault gets. |
| `src/server/http/preflight.ts` | Changing which cross-origin requests a browser may send to the server. |
| `src/server/http/review-requests.ts` | Changing the order in which a review route's request is read, checked and answered. |
| `src/server/http/command-requests.ts` | Changing how site.bind or review.retire is read, checked and answered. |
| `src/server/http/library-requests.ts` | Changing how a Library request is read, checked and answered, or when the Library counts as seen. |
| `src/server/http/signed-requests.ts` | Changing how a signed request, the menu bar's or a command's, is checked and answered. |
| `src/server/http/dispatch.ts` | Changing which kind of route a request goes to, what a wrong Host gets, or what is answered while the server is starting. |
| `src/server/system/listeners.ts` | Changing which addresses and ports the server listens on, or what stops it from starting. |
| `src/server/system/pages-port.ts` | Changing which port pages are served on when no option names one. |
| `src/server/system/one-server.ts` | Changing what happens when a second server is started on a state folder that has one. |
| `src/server/system/beat.ts` | Adding work to the server's 15-second timer, or when one of its jobs stopped running. |
| `src/server/system/health-probe.ts` | Changing how a command waits for a server that is starting. |
| `src/server/http/layer-script.ts` | Changing how the review layer's built file is read and served, or when a rebuilt one is picked up. |
| `src/server/store/ready-reading.ts` | Changing how a command reads service.json, or what it does when the file is torn, missing or names a server that is gone. |
| `src/server/loading.ts` | Changing what the server reads before it answers its first request, or how long that keeps other requests waiting. |
| `src/server/ready-report.ts` | Changing what service.json says about the pages port, the printed addresses or the login item. |
| `src/server/server-parts.ts` | Adding a part to the server, or changing what its reviews, Library, menu bar and routes are given. |
| `src/server/main.ts` | Changing the order in which the server starts or stops, or when lahe serve fails. |
| `src/server/direct-start.ts` | Changing the environment a test uses to start a server without the lahe command. |

### Where the why goes

Drafts. Adjust them to the code as built.

**`docs/ongoing/code/server-http.md`**

> ## `request-door.ts`: before anything is handled
>
> The server listens before it has read anything. A server that is not on its port looks dead: commands start another one, and every open page says it cannot be reached. But until all is read, every answer would be wrong: "unknown review", "not registered", a second window. So a request waits at the door, and only `health` says that it is starting.
>
> After a stall the requests of callers who gave up stand in front of the live ones, and doing each of them makes the next stall. Node reads a goodbye on the turn after it reads the request. So a request waits that one turn, and a read whose caller has left is dropped. A post is always carried out: a page sends the reviewer's last words as its tab closes. Node throws away a body that nobody was reading when the connection closed, so reading begins as the request arrives.
>
> ## `bodies.ts`
>
> A caller that sends too much used to see its connection cut, which looks like a server that died. It is told, and the rest is thrown away unread for a while: a connection that is closed while the other side still sends loses the answer.
>
> ## `dispatch.ts`: the Host first
>
> Any website can make its own name point at this computer. What tells its request from ours is the Host it carries. So the Host is looked at before a preflight and before a route.
>
> A page's name is not answered on the API port. The page would run there under a second origin.
>
> ## `page-addresses.ts`
>
> A browser hides every refusal from a page. `health` is the one place where a page can find out why nothing works. So it must not guess: when it is not known yet whether `.lahe` works on this computer, it leaves the answer out.
>
> ## `library-requests.ts`
>
> "Seen" keeps the server up for two minutes. It is stamped when the answer has gone, so a page that left does not count.

**`docs/ongoing/code/server-system.md`**

> ## `listeners.ts`
>
> A browser tries `::1` first for a `.localhost` name. A machine with no `::1` is served on `127.0.0.1` alone. A `::1` port that another program holds stops the start: the browser would load that program at a Lahe address.
>
> ## `one-server.ts`
>
> Two servers on one folder write the same logs, and each gives out the same numbers. The port kept them apart until somebody named another port. It refuses only what it can prove. A slow answer must never keep the server from starting.
>
> ## `beat.ts`
>
> One flag said "running" and was put back only when everything went well. One moment without file handles ended three jobs until the next restart. Each step stands by itself now.

**`docs/ongoing/code/server.md`**, new: `main.ts`, `server-parts.ts`, `loading.ts`, `ready-report.ts`, `direct-start.ts`.

> ## `main.ts`: the order
>
> What can fail without a trace comes first: the folder, the Stop hold, the layer's file. Then the ports, because a port that is taken must be found out before a file is touched. Then everything is read. `service.json` comes last: a command that finds it uses everything it names.
>
> A failure after the ports are bound must give them back. It did not, and the process stayed: it said "starting" to every command, and every command waited.
>
> The Stop marker goes after `service.json`: a login item's start that fails on a taken port must not end the hold.

Also there, from `index.js`: why the port is fixed (13 to 15); why the checks of the addresses are not waited for (1261 to 1265).

**Other docs**

| Where | Edit | Part |
| --- | --- | --- |
| `docs/CONTRACTS.md` 953 to 975 | `address_known` can be left out; the Library's "seen" | a, b |
| `docs/CONTRACTS.md`, the error table and `events.append` | 413 | a |
| `docs/CONTRACTS.md` 1887 on | One server for a folder; `service.json` is mended | b |
| `docs/ongoing/SERVING_ARCHITECTURES.md`, `STABLE_ADDRESSES.md` | Three silences; the kept proof; the new paths | b |
| `docs/ongoing/PERFORMANCE.md` 29 to 90 | The new paths; T3 | b |
| `docs/ongoing/ARCHITECTURE.md`, `docs/README.md`, `CLAUDE.md` | The entry's path. `CLAUDE.md`: only its line on `src/service/index.js` in "Running the gate", if it has one | b |
| `docs/diagrams/system_overview.md`, `module_map.md` | The entry's path | b |
| `parts/target_layout.md` | The 22 modules for the row `index.js`; a row for `request_door.js` | each |

Run `npm run docs:tests` at the end of each part. Left out as history: task owners, brief and requirement numbers, dates.

# Chapter B: CLI, the commands

## B1. Scope

### Old files

| File | Lines | Goes to | Part |
| --- | --- | --- | --- |
| `src/cli/ask_helper.js` | 199 | `server/` | CLI-1 |
| `commands/serve.js` | 392 | `commands/serve`, `server/` | CLI-1 |
| `commands/session.js`, 65 to 383: finding, starting, stopping | about 320 | `server/` | CLI-1 |
| `commands/session.js`, the rest | about 410 | `session/` | CLI-2 |
| `commands/status.js` | 1,695 | `status/` | CLI-2 |
| `commands/monitor.js`, `codex_monitor.js` | 929 | `watch/` | CLI-3 |
| `commands/add.js`, `review.js`, `write.js` | 2,437 | `reviews/`, `add/`, `review/` | CLI-4 |
| `commands/library.js` | 440 | `library/` | CLI-4 |
| `commands/install.js`, `menubar.js`, `style.js` | 1,059 | `install/`, two commands | CLI-5 |
| `commands/reply.js`, `hook.js` | 1,045 | `reply/`, `hook/` | CLI-5 |
| `src/cli/index.js`, `bin/lahe.js`'s last step | 108, 41 | `main.ts` | CLI-6 |
| **All** | **9,075** | | |

### New modules

Under `src/cli/`. Each stays under 400 lines, and each folder is one part's.

| Module | Its one job |
| --- | --- |
| `command.ts` | what a command is given and answers |
| `clone.ts` | where this clone's own files are |
| **`server/`: talking to the server (CLI-1)** | |
| `ask-server.ts` | one question, asked again, with a limit |
| `find-server.ts` | is it ours, starting, busy, a stranger or not there |
| `ensure-server.ts` | the one start and replacement |
| `stop-server.ts` | the one stop |
| `last-close.ts` | what the last close of a session does to the server |
| `port-holder.ts` | is a port taken. **Written whole** |
| `signed-ask.ts` | a signed request (CLI-2) |
| **`status/` (CLI-2)** | |
| `status-args.ts`, `run-status.ts` | the options; the order |
| `which-reviews.ts` | which reviews are asked for |
| `read-reviews.ts` | reading them, from the server or the disk |
| `open-items.ts` | what counts as work |
| `drain.ts` | what waits for a session. **The drain and the monitor both use it** |
| `drain-line.ts` | one item as the drain prints it |
| `ended-ledger.ts`, `library-requests.ts` | what is told once |
| `served-at.ts`, `machine-lines.ts`, `status-text.ts` | the text for a person |
| **`session/` (CLI-2)** | |
| `session-args.ts`, `session-rows.ts`, `take-over.ts` | the options; the list; the handoff |
| **`watch/` (CLI-3)** | |
| `watch-args.ts`, `run-watch.ts` | the options; the start |
| `watch-set.ts` | which sessions, and their heartbeats |
| `watch-loop.ts` | look, hand over, wait |
| `wake-line.ts` | the one line |
| `codex-start.ts`, `codex-worker.ts`, `codex-queue.ts`, `codex-registry.ts` | the Codex watcher |
| **`reviews/`, `add/`, `review/`, `library/` (CLI-4)** | |
| `reviews/review-index.ts` | every `meta.json`, read once for each command |
| `add/add-options.ts`, `target.ts`, `pick-review.ts`, `record-review.ts`, `remove-line.ts`, `add-page.ts`, `add-text.ts` | `lahe add` |
| `review/review-options.ts`, `open-review.ts`, `others-review.ts`, `site-plan.ts`, `bind-site.ts`, `retire.ts`, `notes-path.ts` | `lahe review`, `lahe write` |
| `library/library-args.ts`, `library-address.ts`, `serve-request.ts` | `lahe library` |
| **`install/`, `reply/`, `hook/` (CLI-5)** | |
| `install/install-parts.ts`, `run-install.ts`, `login-item-step.ts`, `address-setup.ts`, `icon.ts`, `accounts.ts` | `lahe install` and `uninstall` |
| `reply/reply-args.ts`, `reply-rules.ts`, `reply-batch.ts`, `write-replies.ts` | `lahe reply` |
| `hook/transcript.ts`, `stop-decision.ts` | `lahe hook stop` |
| **`commands/<name>.ts`, 13 files, and `main.ts` (CLI-6)** | parse, call, print |

And outside: `src/server/store/ready-reading.ts` (SV7b brings it), `src/server/sessions/monitor-holder.ts` (**written whole**, CLI-3), `src/server/sessions/handed-over.ts` (CLI-3), `src/server/http/status-route.ts` and `src/contract/status-answer.ts` (CLI-2).

### How the folder holds both kinds of file

`src/cli/` has CommonJS files, so its own `package.json` with `"type": "module"` can come only when the last of them is gone. Until then each new folder has its own `package.json`, and the TypeScript of a command lives there. *Tried:* it compiles and runs so.

- CLI-1 to CLI-5: the old file at its old path stays JavaScript and becomes a few lines that call the new folder. It is what the dispatcher and the tests load.
- CLI-6: `src/cli/package.json` comes, the ones below it go, `commands/<name>.ts` and `main.ts` take over, and each old path is a forwarder in ES module syntax: `export * from "./status.ts";`. A test's `require` of it works on Node 24.

`src/cli/index.js` forwards to `main.ts`; `ask_helper.js` and `codex_monitor.js` forward too. `package.json` files that go are removed by the orchestrator, in the commit.

### The two cycles end

| Cycle | What moves | After |
| --- | --- | --- |
| `codex_monitor` with `monitor` | The loop to `watch/watch-loop.ts`, its start to `run-watch.ts`. The command picks one of two; the worker calls `run-watch` | `commands/monitor` → `codex-start`, `run-watch`. `codex-worker` → `run-watch`. `codex-start` starts the worker by its path and imports nothing of it |
| `review` with `write` | The path rules to `review/notes-path.ts`, the opening to `open-review.ts` with a `Mode` | `commands/write` → `notes-path`, `open-review`. `open-review` → `notes-path` |

Three more go with them: `add` and `review` into `session`, and `session` into `status`, were chains that one more line would have closed.

```text
command, clone                        -> contract
server/*                              -> server/system, store/ready-reading
reviews/review-index                  -> store/review-files
status/*                              -> server/*, reviews/*
session/*                             -> status/open-items, status/read-reviews, server/*
watch/*                               -> status/drain, server/*
add/*                                 -> reviews/*, server/*
review/*                              -> add/*, reviews/*, server/*
library/*, install/*, reply/*, hook/* -> server/* (types and parts)
commands/*                            -> their own folder
main                                  -> commands
```

### Edits outside the new modules

| File | Edit | Part |
| --- | --- | --- |
| `src/server/system/quiet-moment.ts` | After the first look, only the 50 newest logs are looked at again (D39) | 1 |
| `src/server/system/health-probe.ts` | Goes, when the last command uses `find-server.ts`. `serve` keeps `probeHealth` for the tests | 6 |
| `src/contract/routes.ts`, `src/server/http/route-match.ts`, `routes.ts`, `signed-requests.ts` | The route `status.read` (D28) | 2 |
| `src/server/library/reader.ts` **[SV6a]** | `counts(id)`: `ready` and `drafts` of a held review | 2 |
| `src/server/sessions/command-block.ts:14` | `shellWord(wake)` (D30) | 3 |
| `src/server/sessions/liveness.ts`: `livenessFrom`, `isListening`, `presence` | A hand-over counts (D24) | 3 |
| `src/server/store/ready-file.ts` | The list of reviews goes; `SERVICE_CONTRACT` 18 (D34) | 6 |
| `test/helpers/service.js`: `tokenFromReadyFile` | Reads the token from `meta.json` | 6 |
| `test/helpers/helper_contract_preload.js` | Changes what `health` says in one place, `find-server.ts` | 1 |
| `scripts/spike_login_item.js:204` | the new path | 5 |

**Dropped, because nothing uses it:** in `add.js`: `assetDirBeside`, `libraryForServer`, `libraryFor`, `ASSET_DIR_NAMES`, `toUrlPath`, and the re-exports of the script line's functions. The flags `--under-review`, `--served-by-helper` and `--notes` of `lahe add` (D35). In `status.js`: `readyOf`, `targetPathsOfReview` and two more readings of the same `meta.json`. In `monitor.js`: `parseDrain`, which read back the text that `status` had just written. In `session.js`: its copy of `stop-ask.ts` **[SV6b]**. The three copies of "read `service.json`", the two of "is this port free", the three of "start and wait".

## B2. Behavior: talking to the server

### Asking (`ask-server.ts`, `find-server.ts`)

- **X1. No request is without a limit.** **New (D20).** One try has 4 s. The tries together have 12 s, and a try that has begun gets its whole 4. Between tries: 250 ms, doubled up to 2 s. A 4xx is an answer and is not asked again, but for an unknown review: 3.1 s later, for the server looks on disk once in 3 s. Only requests that may be done twice go this way.
- **X2. `findServer` answers one of six:**

  | Answer | When | A command then |
  | --- | --- | --- |
  | `ours` | `health` with this folder's `state_id`, or with none | goes on |
  | `other-folder` | another `state_id` | stops: "the helper on … uses a different state folder …", as today |
  | `starting` | it still says so when the time is up | waits on (X5), or says so |
  | `silent` | something took the connection and gave no answer | **never** starts another, never stops it, never writes beside it |
  | `stranger` | an answer that is not Lahe's | says at once that the port is taken. **New (D22)** |
  | `none` | nobody listens | starts one, or reads the disk |

  Today `probeHealth` answers `null` for four of the six.
- **X3. Stopping.** One function. It sends a signal only when `health` on the recorded port gives the `started_at` that `service.json` records, so a process number that another program has now is never signalled. (security) It writes who asked and why to `helper.log` first, without the command's arguments: they hold paths. It waits up to 60 s for the process to be gone, and then says so.
- **X4. Who is on the port after a start** is the server of this folder: `started_at` in `health` and in `service.json` agree. Only then is a token written into a page. (security)

### Starting and replacing (`ensure-server.ts`)

- **X5. A start** is asked of the login item when one is installed for this port; else a process is started, detached. The command waits up to **40 s** for it, and for as long as `health` says `starting`, at most two minutes. **New (D21)**, today 15 s, and 40 s through the login item.
  - A process that exits is noticed at once. One that lost the port to another start is no failure: that server answers.
  - After the wait the process is **left running**, and the sentence says: "it has not answered yet and may still be starting: run the same command again". Today it says "did not start".
- **X6. A server that answers is replaced only when** its `service_contract` is lower, or it started before the newest file of the code it runs.

  | Found | A page is open | Today and new |
  | --- | --- | --- |
  | contract higher | | refused: "Update this clone …" |
  | contract lower, the login item runs another clone | | refused, with that clone's name |
  | contract lower | any | replaced |
  | older than its code, not installed | yes | kept; the sentence says why |
  | older than its code, installed | any | replaced at a quiet moment, else kept: busy |
  | `serve --restart` | any | replaced |

- **X7.** While the menu's Stop holds, no command starts or replaces a server on that folder: exit 1 with the stop line.
- **X8. The last close** (`last-close.ts`). The server stays when it always runs, when it did not answer, when the Library asked within two minutes, or when a page's window was heard from within two minutes. When it stays and does not always run, `stop-ask.ts` **[SV6b]** leaves the wish to stop. Else it is stopped.
- **X9. Is a port taken?** A connection is tried. **New (D33).** Today the command binds the port for an instant: a server that starts in that instant finds its port taken and fails. Read, not run. A connection that hangs for a second counts as taken: with the port-80 forward on, the pages port does that on a Mac.

### `service.json` (`ready-reading.ts`)

- **X10.** Four answers: read, none, damaged, unreadable. A damaged one beside a server that is ours: the command says "service.json could not be read; the helper writes it again within 15 seconds, so run the same command again". *Ran:* today it says "it is not this state directory's helper. Free the port", which is false.

## B3. Behavior: each command

Every command prints its usage to standard output and exits 0 for `--help`, prints an option it does not know with the usage to standard error and exits 4, and takes `--state-dir`. A state folder that is refused is exit 1, but where the table says otherwise. Sentences are today's, letter for letter, but for section B9.

| Command | Arguments | Exit codes | Standard output | Standard error | Writes | The same again |
| --- | --- | --- | --- | --- | --- | --- |
| `lahe` | none, `--help`, `--version` | 4 without a command; 0; 4 for an unknown one | usage, or the version | "unknown command" and the usage | nothing | the same |
| `serve` | `--port` (0 for any), `--always-on`, `--review`, `--origin`, repeatable; `--restart` | 0 stopped or one was there already; 1 a port, the Stop hold, the login item's port; 4 | "listening on …", or "already answering" and, when it is old, two lines more | the reason | the server's | "already answering", 0 |
| `serve --restart` | the same | 0 once the new one answers; 1 | who is interrupted; "restarted …" | the reason | `helper.log` | restarts again |
| `review <target>` | `--session`, `--new-session`, `--name`, and `add`'s but `--under-review` and the like | 0; 1 server, port or session trouble; 4 | `add`'s report, then `open`, `root`, `scope`, for Markdown `source`, `rebuild`, `links`; the command block | the reason; "--name was not applied …" | a session, the review, a rendered page, the site | the same review and address |
| `review` of another session's file | | 0; 4 with `--new` | `open`, `review`, whose it is, what to do | | nothing | the same |
| `review retire <id> --session <id>` | `--port` | 0; 1 refused; 2 no server; 4 | "review … retired at …" | the reason | through the server | the same time |
| `write <file.md>` | `--session`, `--name`, `--port` | as `review`; 4 for a path it refuses | "created …" when it made it, then `review`'s with `notes in` | the reason | the file when it is new, never over one | the same page |
| `add <target>` | `--new`, `--review`, `--session`, `--adopt`, `--only`, `--remove`, `--origin` repeatable, `--source`, `--port` | 0; 1; 4 | the report, with the script line for an app | the reason | the review; the page's script line and the layer's copy beside it, for a file with no server of ours | the same review; the same bytes in the page |
| `add --remove` | | 0 | what was taken out, what was left | | the page without the line; deletes the copy only when it is byte for byte this clone's | "carries no lahe script line" |
| `status` | `--session`, `--review` | 0; 2 nothing readable; 3 unknown review; 4 | B3, status | the reason | nothing | the same |
| `status --json` | | the same | one line for each open item, then the summary | | nothing | the same |
| `status --json --quiet` with `--session`: the drain | `--handoff-rev` | the same; 4 closed; 6 an old wake | the items; the summary when it says something | **new (D26):** what could not be read | `activity.json`; `ended-delivered.log` | the same items until they are answered |
| `monitor --session <id>…` | `--interval` 1 to 3600, `--codex`, `--handoff-rev` after its session | 0 work; 4 usage, unknown session, another monitor; 5 closed; 6 taken over | one line, once | the reason; "no longer watching it" | `monitor.json`, `delivered.json`, the two ledgers | waits on what it has already told |
| `session list` | `--json` | 0; 1 | a line for each, then the hint; "no agent sessions in …" | | nothing | the same |
| `session close <id>` | `--port` | 0; 1 unknown | one line: closed, and what became of the server | the reason | `session.json`, `wake.log`, perhaps `stop-when-quiet.json` | 0, the same line |
| `session reopen <id>` | `--port` | 0; 1 | one line, and `helper` when it was replaced or kept | the reason | `session.json` | 0 |
| `session takeover <id>` | `--name`, `--request`, `--port` | 0; 1; 4 somebody is listening | one line, `handoff`, `catch-up`, the command block | the reason | `session.json`, `wake.log` | another handoff: the number goes up |
| `session name <id> "<name>"`, or `--from-review <review>` | | 0; 1; 4 | the name, or "has no name now" | the reason | `session.json` | the same |
| `library` | `--session`, `--name`, `--json`, `--port` | 0; 2 server; 4 | `session` when it made one, `Library`, `attached`, `open it`, the command block | the reason | a session, `catalog-attach.json` | bare: another session. With `--session`: the same |
| `library serve <request> --session <id>` | `--port` | `review`'s; 4 refused | `review`'s, and the note about a legacy review | the reason | `review`'s, `activity.json` | the same page |
| `library answer <request> --session <id> --status done\|refused --text` | | 0; 4 | "answered …" | the reason | one line in `catalog-requests.jsonl` | 4: "already answered", with the first answer |
| `style add <folder>…`, `style list` | | 0; 1 a folder refused; 4 | what was installed; the list | the reason and what a style needs | `styles/<id>/` | replaced |
| `install` | `--menu-bar`, `--no-menu-bar`, `--port-80`, `--lahe-names`, `--port` | 0; 1; 4 | what was set up | the reason | the login item, `install.json`, the icon, the admin files | the item is replaced |
| `uninstall` | `--port` | 0; 1; 4 | what was taken out | the reason | takes them out | "nothing to uninstall" |
| `menubar show`, `rebuild` | | 0; 1; 4 | one line | the reason | the app | the same |
| `reply …` | B3, reply | 0; 2 state folder; 3 unknown review; 4 | `{"item","status"}` for each | the reason; warnings | one line, or all lines of a batch in one write | a second line |
| `hook stop` | the hook's JSON on standard input | always 0 | nothing, or one `{"decision":"block","reason"}` | nothing | nothing | the same |

### What agents rely on, word for word

The skill, the docs or a test names each of these. **They do not change in this slice.**

- **Exit codes:** `CLI_EXIT` (0, 2, 3, 4, 5, 6) as the table gives them. For a monitor the skill explains 0, 4, 5 and 6 only. After D25 it ends with no other.
- **Commands as printed:** `lahe status --session <id> --json --quiet`, `lahe monitor --session <id>`, `lahe session takeover <id>`, `lahe session close <id>`, `lahe review retire <review-id> --session <id>`, `--state-dir` when the folder is not the usual one, `--handoff-rev` in a queued drain, `--request`.
- **The wake line,** whole: "LAHE ACTION REQUIRED: N item waiting. Do not end this turn. …", on standard output, once.
- **`lahe review`:** the names of its lines, `open`, `root`, `scope`, `source`, `rebuild`, `links`, `notes in`, `wake`, `monitor`, `drain`, `close`, `exits`, `review`, `session`, `folder`, and "minted just now", "reused, …". `one line per wake`. The words about another session's review.
- **`session   <id>  (started for this agent)`** and `"session":"<id>","session_created":true` of `lahe library`, and **`agent session <id> taken over explicitly`** with `handoff   <n>`: the Stop hook reads them in a transcript (`hook.js:77-89`). So do every `lahe monitor --session` line. A changed space breaks the hook.
- **The drain's shape:** page text under `page`, `ended_reviews`, `catalog_requests`, `liveness`, an empty field left out (`docs/CONTRACTS.md`, `lahe status`).
- **`lahe reply`** prints only the item and the status. "nothing written" opens the refusal of a batch.
- **`lahe library --json`:** `url`, `attached`, `helper_started`, `session`, `session_created`.
- **The Stop hook's reason,** whole: `docs/CLI.md` and the skill quote it, and two tests compare.

*Ran:* the outputs of `review`, `status`, the drain, `monitor` and `session list` over a real server are kept beside the comparison (B8) as its first cases.

### `lahe status`

- **U1. Which reviews.** With `--review`, that one; owned by another session: 3. With `--session`, that session's. Else all of them, in the order of their ids.
- **U2. How they are found.** With a server: one signed `status.read`, which answers from memory (U7). Without one, or when it says that it cannot tell: every `meta.json`, once (R1).
- **U3. What is open:** state `ready` with no reply, and no answer that waits for a drawing. One rule, `isUnansweredReady`, for the drain, the monitor, the list and the rail.
- **U4. Where a review is read from.** The server, `review.read`, 8 at a time. With no server: `review.json` when the log is no newer, else the log, folded.
- **U5. Three ends of a read:** read, not there, **not readable just now.** **New (D26).** One that could not be read is named on standard error, in every form of the command, and the exit code is 2 even when others were read. The items that were read are printed first. *Ran:* today a drain over two reviews, one not readable, prints nothing and exits 0. The agent takes that for "nothing waits".
- **U6. The text for a person.** The lines and their order are today's. When a server is there and did not answer in time, the lines that need it say so (B9), and "no helper is running" is said only when nobody listens on the port.
- **U7. A plain `lahe status`** asks `status.read` once. For a review with nothing open and no draft it reads `review.json` and `meta.json` from the disk. It asks `review.read` only for the others. **New (D28). The route is for the owner (security point 1).** *Ran:* today 5,001 requests, one after the other.
- **U8. A drain marks** `activity.json`: the agent is there. A plain read and a monitor's look do not.
- **U9. What is told once,** and to whom: today's ledger, `woke` by a monitor, `drained` by a drain with nothing left open, each with the handoff's number. Marks are written after the output.
- **U10.** `--seen-file` stays, as documented: taken, and not taught.

### `lahe session`

- **V1.** `list` counts open work as U3 does. With no server it reads `review.json` when the log is no newer, else the log. **New (D38).** *Ran:* today it folds every log: 43,298 reads and 5.7 s at 5,000 reviews.
- **V2.** `takeover` of a session that somebody listens to is refused with 4, unless `--request` names a request of the Library for that session. "Somebody listens" is `isListening`, and a heartbeat whose process number belongs to a younger program does not count (M3).
- **V3. A takeover holds.** The command reads the record once more just before it prints. When the number on disk is lower than its own, a rename that had read the old record wrote it back: it takes the session again. **New (D27).** `setName` also reads the record again just before it renames its file into place. *Ran:* today one rename in another process, begun before the takeover and ended after it, leaves `handoff_rev` 0.
- **V4.** `close` closes the session first. What becomes of the server is X8. A server that did not stop within 60 s fails the command, and the session stays closed.

### `lahe monitor`

- **M1. The start,** in this order: the options; under Codex, `--codex` is added; each session is read: unknown is 4, another handoff than `--handoff-rev` is left out with a line, all of them so: 6; closed ones are left out, all of them so: 5; another monitor: 4 (M3); the first heartbeat; then the first look.
- **M2. The heartbeat** is written every 15 s by a timer of its own, whatever a look or `--interval` takes. **New (D23).** Today once a loop: with `--interval 60`, or a slow look, a second monitor starts beside the first. *Ran:* with a heartbeat 46 s old and its process alive, a second one starts.
- **M3. Another monitor holds the session when** its heartbeat is of this handoff, was written since the computer started, its process is alive, **and that process is older than the heartbeat.** **New (D23).** A program that has the number now began after the monitor wrote. `ps` says how long a process runs; one look takes about 11 ms. Where that cannot be told (Windows), a heartbeat older than 45 s holds nothing, as today. *Ran:* today a dead monitor's number, given to another program, refuses the new monitor with "already has a live monitor", and the skill says "Keep the monitor you have".
- **M4. Two monitors that start at once:** each reads the file before it writes its next heartbeat. The one that finds another live monitor there ends with 4. **New (D23).** At most one of two ends.
- **M5. A signal** (`SIGTERM`, `SIGINT`, `SIGHUP`) takes the heartbeat away, and then ends the process as the signal would have. The host sees what it sees today. **New (D23).** *Ran:* today the heartbeat stays.
- **M6. A look:** who still owns each session; then the drain of each (`status/drain.ts`), which marks no activity; then once more who owns each. Work of a session that changed hands in between is not told.
- **M7.** New is: an item at a revision that this handoff was not told; an ended review; a request. What was told is in `delivered.json`. Nothing new: it waits.
- **M8. The hand-over:** the line; `delivered.json`; the ledgers; a note that work was handed over (M9); the heartbeat goes; exit 0. When the line cannot be written, nothing is marked.
- **M9. An agent that was just given work is there.** `handed-over.json` in the session's folder holds the time and the handoff. For 10 minutes `isListening` is true and the Library says "working"; the rail says "agent listening" for 2 minutes. **New (D24).** *Ran:* today, right after the line, no heartbeat and no command is on record, and another agent took the session over with no question. The rail's count of 2 minutes is the time after which it calls out that nobody is there: an agent that died is reported as early as today. *Tried* with the note in `monitor.json`: it works, but eight pinned cases read that file as "no monitor". So it has its own file.
- **M10. A review that cannot be read does not end a monitor.** It says so once for each reason, and looks again. **New (D25).** *Ran:* today it exits 2, "nothing readable", which no guide explains, and the session is not watched.
- **M11. A session's record that cannot be read just now:** the same. **New (D25).** Today: exit 4.

### The Codex watcher

- **C1.** `--codex` needs `CODEX_THREAD_ID` or `CODEX_SESSION_ID` in the shape of an id. (security: it becomes a file name and an argument)
- **C2.** One watcher for each conversation. Starting it again adds the sessions to the running one. A session that changed hands is left out.
- **C3.** Before it starts anything it asks whether `codex queue` is there and whether the daemon's socket answers. Each has 10 s.
- **C4. A wake** goes to `codex queue` as one argument, with no page text. It has **60 s**. **New (D36).** Taken: everything is marked, exit 0. Refused: not marked, and tried again after 15 s, 30 s and so on up to 5 minutes. **Killed by the limit: it cannot be told whether Codex took it.** It waits 5 minutes before the next try. Today: 10 s, and again every 15 s, so a slow Codex gets the same wake again and again.
- **C5.** The lock of the registry is taken over only when its process is dead.

### `lahe add`, `lahe review`, `lahe write`

- **R1. Every `meta.json` is read once for each command,** by one index. **New (D29).** *Ran:* `lahe review` reads all of them three times: 15,325 reads at 5,000 reviews.
- **R2. Which review,** in this order: `--review`; the script line in the page; the newest review of this session that recorded this path. `--new` skips all three. A retired one never counts.
- **R3.** A review of another session is refused, and so is `--adopt` with no pick-up of that review waiting for this session. (security)
- **R4. Who writes.** No server: the command writes on disk, then starts one. A server is there: **a review that exists is changed only through it,** a new one is written on disk beside it, and the server is asked for it. **New (D34)** for a review that the server does not hold: today the command reads the list in `service.json` and writes such a review itself. The server finds it when it is asked.
- **R5.** A page is written only after the server has shown that it takes the review. A failed `add` puts nothing into a page.
- **R6.** `lahe review`: one review for each file. What it prints for a file of another session, and that it makes nothing then, stays. A failed review closes the session it made, and then X8.
- **R7.** `lahe write`: `.md` or `.markdown`; the folder must be there; no symlink, no second hard link, never over a file. (security)
- **R8. The port's trouble is said at once:** a stranger on the API port. **New (D22).** *Ran:* today `lahe review` and `add` wait 15 s and say "gave up … waiting for the helper to answer".

### `lahe reply`

- **Y1.** Arguments, checks and their order are today's: options; standard input; the rules for each status; the state folder; the review; for a proofread, the item at that revision; then one append.
- **Y2.** A batch is checked whole. One bad entry: nothing is written.
- **Y3.** An old revision is a warning, not a refusal: the fold decides.
- **Y4.** A review folder that cannot be looked at just now is exit 4 with its reason, not "no review". **New (D26).**

### `lahe install`, `uninstall`, `menubar`

- **I1.** The checks, in this order: the options; a terminal; not root; a system it knows; the state folder. (security: a person runs it)
- **I2.** Then: icon only, when that is all that is asked; on Linux, a user systemd; other accounts (a warning); was a server running; the old item goes; the server stops; the admin steps; `install.json`; the Stop marker goes; the item is written and loaded; up to 120 s for its server; the icon.
- **I3. What an earlier install set up is read from the files,** not only from `install.json`: the forward's rule and boot item with Lahe's mark and this pages port; the resolver file with the mark. **New (D31).** *Ran:* a failed install takes `install.json` away; the next one writes `port_80: false`, with the forward still there.
- **I4. A failed install** puts back: the server on demand, when one ran; and what this run set up as root comes out. What an earlier run set up stays, and I3 finds it.
- **I5.** Files are removed as root only when they carry Lahe's mark. (security)
- **I6.** The words for an agent: "Ask your human to run `lahe install` in their own terminal window." **New (D32).** Today it says to type `! lahe install`, which has no terminal and is refused with the same words.
- **I7.** `install` over a loaded item: `loadItem` of SV1 waits for launchd to let go and tries again.

### `lahe hook stop`

- **K1.** Always exit 0, silent on any doubt. One block a turn. Which sessions are the agent's, and which need a watcher, is today's rule. The rows about it on the board stay out.
- **K2.** It uses `monitorAlive` as it is: a block for nothing is worse than a missed one. It does not ask `ps`.

## B4. Callers and module design

SV1's to SV6's rules hold. Everything below compiled together under the repo's strict settings and passes ESLint. Where a function has no body here, the builder writes it. `status/library-requests.ts` was compiled with a stand-in for SV6a's reader.

Six choices carry the design:

- **`FoundServer` has six states.** "None" is the only one that lets a command start a server or write a held review's log. Today `null` meant four things.
- **`ensureServer` is the only start.** `add`, `session`, `library`, `review` and `serve --restart` had three of them, with 15 s, 15 s and 15 s, and three sets of words.
- **`drain()` answers data, not text.** The drain prints it. The monitor counts it. Its `commit()` is called after the output, by whoever made the output.
- **A review that was not read is a value,** `ReviewUnread`, beside those that were.
- **`Command.run(argv, options)` keeps today's shape and option names** (`stdout`, `stderr`, `now`, `stateDir`), so most tests of a command's output need no edit.
- **`addPage(options, served)` is called with options, not with a made-up command line.** What only `lahe review` may say is in `ServedBy`.

### Callers

**From outside `src/cli/`,** found by script: the wrapper of `npm run install-cli`, the login item, the icon's rebuild (`rebuild-tick.ts:16`), the Stop hook that `scripts/install-skills.js:104` writes, the menu bar app, the tests and `skills/verify-lahe` all run **`bin/lahe.js`**, whose path stays. `scripts/spike_login_item.js:204-237` loads `install.js`: `run(args, deps)`, `uninstall.run(…)`. Nothing under `src/service/` or `src/server/` loads a command. The unit files are in B7.

**Between the commands,** every call, with the real arguments. The calls of the right column were compiled against the new signatures, but for those marked °.

| Old | Called from, with | New |
| --- | --- | --- |
| `ask_helper.findHelper(dir, port, { totalMs }?)` | `review.js:465`, `add.js:1023`, `install.js:315`, `session.js:142, 183` | `findServer(dir, port, options?)` |
| `ask_helper.ask({ … })` | `review.js:630`, `add.js:1193, 1203` | `ask(question)` |
| `ask_helper.note(dir, line)`, `caller(session?)` | `install.js:345`, `session.js:147` | the same names |
| `session.startHelper(dir, port, { session }?)` | `library.js:241`, `review.js:527`, `install.js:331` | `ensureServer(dir, port, { session }?)` |
| `session.stopVerifiedHelper(dir, why, session?)` | `review.js:417`, `add.js:1121`, `serve.js:154`, `install.js:282` | `stopServer(dir, why, session?)` |
| `session.staleDecision(dir, alive, installed)`, `otherCloneSentence(installed)` | `add.js:1094, 1110` | inside `ensureServer` |
| `session.helperStillWanted(dir, now)`, `askStopWhenQuiet(dir, now, why)` | `review.js:414, 416` | `closeLastSession(dir, session, now)`, `askLaterStop(dir, now, why)` |
| `service.probeHealth("127.0.0.1", port, { timeoutMs }?)` | the eleven places of A3 | `findServer` |
| `add.parseArgs(list)`, `USAGE` | `review.js:42, 94, 249, 235` | `parseReview(argv)`; the usage from `add-options.ts` |
| `add.classify(target)`, `folderEntryPage(target)` | `review.js:101, 509, 540` | `classify(target)` |
| `add.run(list, used)` with a made-up command line | `review.js:389` | `addPage(options, { by: "lahe", notes }, streams)` ° |
| `write.prepare(target)` | `review.js:341` | `prepareNotes(target)` |
| `review.run([file, …], { notes: true, notesFolder })` | `write.js:172` | `openReview(options, { kind: "notes", folder }, streams)` ° |
| `status.run(argv, { stdout, stderr })` for its printed text | `monitor.js:241` | `drain({ … })` ° |
| `status.itemsOf(projection)`, `isUnansweredReady`, `lastItemAt(items)` | `session.js:409, 410, 421` | `itemsOf`, `openItems`, `lastItemAt` |
| `status.reviewsOnDisk(dir)`, `ownerOfReview(dir, review)`, `ago(at, now)` | `session.js:445, 446, 519` | `createReviewIndex(dir)`; `ago(at, now)` of `status-text.ts` |
| `monitor.parseArgs(argv)`, `run(argv, { … })`, `log` | `codex_monitor.js:171, 212, 225` | `parseWatch(argv)`, `runWatch(args, dir, streams, queued)` ° |
| `codex_monitor.start(argv, args, options)` | `monitor.js:266` | `startCodexWatcher(args, dir, streams, env)` ° |

A signature is shown without its body. `export function x(): T;` is where the builder writes one.

### CLI-1

**`src/cli/command.ts`**

```ts
export interface RunOptions {
  readonly stdout?: ((text: string) => void) | undefined;
  readonly stderr?: ((text: string) => void) | undefined;
  readonly now?: number | undefined;
  readonly stateDir?: string | undefined;
  readonly env?: NodeJS.ProcessEnv | undefined;
}
export interface Streams {
  readonly out: (text: string) => void;
  readonly err: (text: string) => void;
}
export interface Command {
  readonly USAGE: string;
  run(argv: readonly string[], options?: RunOptions): Promise<number>;
}
export type StateDir = { readonly ok: true; readonly dir: string } | { readonly ok: false; readonly why: string };

export function streamsOf(options?: RunOptions): Streams;
export function stateDirFrom(flag: string | null, options?: RunOptions): StateDir;
```

`commands/install.ts`, `status.ts` and `menubar.ts` take their seams beside these options: today's names.

**`src/cli/clone.ts`**

```ts
export const CLONE: string;
export const BIN: string;
```

**`src/cli/server/ask-server.ts`**

```ts
import type { RouteName } from "../../contract/routes.ts";

export const TRY_MS = 4000;
export const TOTAL_MS = 12000;

export interface Question {
  readonly dir: string;
  readonly port: number;
  readonly route: RouteName;
  readonly about: string;
  readonly query?: string | undefined;
  readonly headers?: Readonly<Record<string, string>> | undefined;
  readonly body?: unknown;
  readonly session?: string | null | undefined;
  readonly totalMs?: number | undefined;
}
export type Asked =
  | { readonly state: "answered"; readonly body: unknown }
  | { readonly state: "refused"; readonly code: string | null; readonly why: string }
  | { readonly state: "nobody" }
  | { readonly state: "silent"; readonly why: string };

export function ask(question: Question): Promise<Asked>;
export function caller(session?: string | null): string;
export function note(dir: string, line: string): void;
```

**`src/cli/server/find-server.ts`**

```ts
import type { Health } from "../../server/system/health-probe.ts";

export type FoundServer =
  | { readonly state: "ours"; readonly health: Health }
  | { readonly state: "other-folder"; readonly health: Health }
  | { readonly state: "starting" }
  | { readonly state: "silent"; readonly why: string }
  | { readonly state: "stranger" }
  | { readonly state: "none" };

export function findServer(dir: string, port: number, options?: { readonly totalMs?: number | undefined; readonly session?: string | null | undefined }): Promise<FoundServer>;
export function serverPort(dir: string, flag: number | null): number;
```

**`src/cli/server/ensure-server.ts`**

```ts
import type { CommandRunner } from "../../server/system/service-manager.ts";
import type { Health } from "../../server/system/health-probe.ts";

export const START_WAIT_MS = 40000;

export type Ensured =
  | { readonly state: "running"; readonly health: Health; readonly change: "none" | "started" }
  | { readonly state: "running"; readonly health: Health; readonly change: "replaced"; readonly why: "older-code" | "older-contract"; readonly sentence: string }
  | { readonly state: "running"; readonly health: Health; readonly change: "kept"; readonly sentence: string }
  | { readonly state: "failed"; readonly why: string; readonly unanswered: boolean };

export interface EnsureOptions {
  readonly session?: string | null | undefined;
  readonly force?: boolean | undefined;
  readonly nowMs?: number | undefined;
  readonly quietMs?: number | undefined;
  readonly quietMaxMs?: number | undefined;
  readonly waitMs?: number | undefined;
  readonly runner?: CommandRunner | undefined;
}

export function ensureServer(dir: string, port: number, options?: EnsureOptions): Promise<Ensured>;
export function spawnServer(dir: string, port: number, options?: EnsureOptions): Promise<Ensured>;
```

**`src/cli/server/stop-server.ts`**

```ts
export const STOP_WAIT_MS = 60000;

export type Stopped =
  | { readonly state: "stopped" }
  | { readonly state: "none" }
  | { readonly state: "not-ours" }
  | { readonly state: "failed"; readonly why: string };

export function stopServer(dir: string, why: string, session?: string | null): Promise<Stopped>;
```

**`src/cli/server/last-close.ts`**

```ts
export type LastClose =
  | { readonly server: "stopped" | "was-not-running" }
  | { readonly server: "left-running"; readonly why: string };

export function closeLastSession(dir: string, session: string, nowMs: number): Promise<LastClose>;
export function askLaterStop(dir: string, nowMs: number, why: string): void;
```

**`src/cli/server/port-holder.ts`**

```ts
import net from "node:net";
import { DEFAULT_HOST } from "../../contract/helper-address.ts";

const LOOK_MS = 1000;

export function portTaken(port: number, withinMs: number = LOOK_MS): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host: DEFAULT_HOST, port });
    const say = (taken: boolean): void => {
      socket.destroy();
      resolve(taken);
    };
    socket.setTimeout(withinMs, () => {
      say(true);
    });
    socket.once("connect", () => {
      say(true);
    });
    socket.once("error", () => {
      say(false);
    });
  });
}
```

### CLI-2

**`src/contract/status-answer.ts`**

```ts
export interface StatusReview {
  readonly id: string;
  readonly session: string;
  readonly ready: number;
  readonly drafts: number;
  readonly page_last_seen_at: string | null;
  readonly last_heal_at: string | null;
}
export interface StatusAnswer {
  readonly complete: boolean;
  readonly reviews: readonly StatusReview[];
}
```

**`src/server/http/status-route.ts`**

```ts
import type { StatusAnswer } from "../../contract/status-answer.ts";
import type { RouteDeps } from "./route-types.ts";

export function statusAnswer(deps: RouteDeps, session: string | null): Promise<StatusAnswer>;
```

`status.read` is a third entry of `SUMMARY_ROUTES`: `GET /lahe/v1/status`, `cli_proof`, `refuse_origin: true`, with an optional `?session=`. `answerSignedRoute` checks it like the other two. `complete` is false while a review's `meta.json` could never be read (`cannotTell`, **[SV6a]**), or the first look is not done. Work is in slices of 30 ms. Before it counts, the server folds waiting replies of reviews that have a ready item, as `review.read` does today.

**`src/cli/server/signed-ask.ts`**

```ts
import type { StatusAnswer } from "../../contract/status-answer.ts";

export function askStatus(dir: string, port: number, session: string | null): Promise<StatusAnswer | null>;
```

It signs with `proofSignedString` and `hmacHex` of `http/proof.ts`, and believes only an answer whose own signature checks. `null` for anything else.

**`src/cli/status/status-args.ts`**

```ts
export interface StatusArgs {
  readonly session: string | null;
  readonly review: string | null;
  readonly json: boolean;
  readonly seenFile: string | null;
  readonly quiet: boolean;
  readonly stateDir: string | null;
  readonly handoffRev: number | null;
}
export type ParsedStatus =
  | { readonly state: "ok"; readonly args: StatusArgs }
  | { readonly state: "help" }
  | { readonly state: "bad"; readonly message: string };

export const USAGE: string;
export function parseStatus(argv: readonly string[]): ParsedStatus;
```

**`src/cli/status/which-reviews.ts`**

```ts
import type { StatusArgs } from "./status-args.ts";

export type Which =
  | { readonly state: "some"; readonly ids: readonly string[] }
  | { readonly state: "refused"; readonly code: number; readonly why: string };

export interface OwnedReviews {
  ownedBy(session: string): Promise<readonly string[]>;
}
export function whichReviews(args: Pick<StatusArgs, "session" | "review">, facts: { readonly dir: string; readonly owned: OwnedReviews }): Promise<Which>;
```

**`src/cli/status/read-reviews.ts`**

```ts
import type { ReviewJson } from "../../domain/review-json.ts";

export const ASKED_AT_ONCE = 8;

export interface ReviewRead {
  readonly id: string;
  readonly owner: string;
  readonly state: "read";
  readonly projection: ReviewJson;
  readonly server: { readonly pageLastSeenAt: string | null; readonly lastHealAt: string | null } | null;
  readonly drafts: number;
  readonly answeredWaiting: ReadonlySet<string>;
}
export interface ReviewUnread {
  readonly id: string;
  readonly owner: string;
  readonly state: "none" | "unreadable";
  readonly why: string;
}
export type ReadReview = ReviewRead | ReviewUnread;

export interface ReviewReader {
  read(ids: readonly string[]): Promise<readonly ReadReview[]>;
  serverState(): "up" | "silent" | "none";
}
export function createReviewReader(options: { readonly dir: string; readonly port: number | null; readonly once: boolean }): ReviewReader;
```

**`src/cli/status/open-items.ts`**

```ts
import type { ProjectedItem, ReviewJson } from "../../domain/review-json.ts";
import type { ReviewRead } from "./read-reviews.ts";

export type PlacedItem = ProjectedItem & { readonly page: { readonly path: string | null; readonly origin: string | null; readonly title: string | null; readonly linked_file?: string } };
export function itemsOf(projection: ReviewJson): readonly PlacedItem[];
export function openItems(read: ReviewRead): readonly PlacedItem[];
export function countsOf(items: readonly PlacedItem[], open: readonly PlacedItem[]): Readonly<Record<string, number>>;
export function lastItemAt(items: readonly PlacedItem[]): string | null;
```

**`src/cli/status/drain-line.ts`**

```ts
import type { JsonObject } from "../../contract/json-object.ts";
import type { PlacedItem } from "./open-items.ts";

export function drainLine(reviewId: string, item: PlacedItem, options: { readonly drain: boolean; readonly takenOverAt: string | null }): JsonObject;
export function leanValue(value: unknown): unknown;
```

**`src/cli/status/ended-ledger.ts`**

```ts
export type Reader = "monitor" | "drain";
export interface Ended {
  readonly review: string;
  readonly agent_session_id: string;
  readonly ended_at: string;
  readonly unanswered_kept: number;
}
export interface EndedReport {
  readonly tell: readonly Ended[];
  commit(): void;
}
export function endedReport(dir: string, session: string, handoffRev: number, ended: readonly Ended[], reader: Reader): EndedReport;
```

**`src/cli/status/library-requests.ts`**

```ts
import type { LibraryReader } from "../../server/library/reader.ts";

export interface RequestEntry {
  readonly request: string;
  readonly action: string;
  readonly review: string;
  readonly session: string;
  readonly kind: string | null;
  readonly origin: string | null;
  readonly moves_with: readonly string[];
  readonly at: string;
  readonly title: string | null;
  readonly path: string | null;
  readonly candidate: string | null;
  readonly folder: string | null;
  readonly handoff: string | null;
  readonly note: string | null;
}
export interface RequestReport {
  readonly entries: readonly RequestEntry[];
  readonly answerer: ReadonlyMap<string, string>;
  commit(): void;
}
export function requestReport(options: {
  readonly dir: string;
  readonly session: string | null;
  readonly nowMs: number;
  readonly reader: () => LibraryReader;
  readonly onlyNew: { readonly handoffRev: number } | null;
}): RequestReport;
```

**`src/cli/status/drain.ts`**

```ts
import type { JsonObject } from "../../contract/json-object.ts";
import type { Reader } from "./ended-ledger.ts";
import type { Ended } from "./ended-ledger.ts";
import type { RequestEntry } from "./library-requests.ts";
import type { OwnedReviews } from "./which-reviews.ts";

export interface Drained {
  readonly items: readonly { readonly key: string; readonly line: JsonObject }[];
  readonly ended: readonly Ended[];
  readonly requests: readonly RequestEntry[];
  readonly unread: readonly { readonly review: string; readonly why: string }[];
  readonly summary: JsonObject;
  commit(): void;
}
export interface DrainOptions {
  readonly dir: string;
  readonly session: string;
  readonly handoffRev: number;
  readonly reader: Reader;
  readonly nowMs: number;
  readonly owned: OwnedReviews;
}
export function drain(options: DrainOptions): Promise<Drained>;
export function summaryNeeded(drained: Drained): boolean;
```

**`src/cli/status/served-at.ts`**

```ts
import type { ReviewMeta } from "../../server/store/review-files.ts";
import type { LibrarySites } from "../../server/library/sites.ts";

export type ServedAt =
  | { readonly via: "site"; readonly address: string | null }
  | { readonly via: "on_disk" | "unserved"; readonly address: null };
export function sitePages(dir: string, printedPort: number): LibrarySites;
export function servedAt(meta: ReviewMeta, session: string, pages: LibrarySites): ServedAt | null;
export function servedLine(served: ServedAt | null): string | null;
```

**`src/cli/status/machine-lines.ts`**

```ts
import type { CommandRunner } from "../../server/system/service-manager.ts";
import type { Ready } from "../../server/store/ready-reading.ts";

export type ServerSeen = "up" | "starting" | "silent" | "none" | "stranger";
export function pagesLines(ready: Ready | null, server: ServerSeen): Promise<readonly string[]>;
export function installLines(dir: string, ready: Ready | null, server: ServerSeen): readonly string[];
export function menubarLines(dir: string, options?: { readonly runner?: CommandRunner | undefined; readonly platform?: string | undefined; readonly uid?: number | undefined; readonly home?: string | undefined; readonly label?: string | undefined }): Promise<readonly string[]>;
```

**`src/cli/status/status-text.ts`**

```ts
import type { ReadReview } from "./read-reviews.ts";
import type { ServedAt } from "./served-at.ts";

export const PAGE_TEXT_LABEL: string;
export function ago(iso: string | null, nowMs: number): string | null;
export function reviewLines(read: ReadReview, facts: { readonly served: ServedAt | null; readonly only: boolean; readonly server: "up" | "silent" | "none"; readonly nowMs: number }): readonly string[];
```

**`src/cli/status/run-status.ts`**

```ts
import type { Streams } from "../command.ts";
import type { StatusArgs } from "./status-args.ts";

export function runStatus(args: StatusArgs, dir: string, streams: Streams, nowMs: number): Promise<number>;
```

**`src/cli/session/session-args.ts`**

```ts
import type { SafeId } from "../../contract/safe-id.ts";

interface Where {
  readonly stateDir: string | null;
}
export type SessionArgs =
  | (Where & { readonly action: "list"; readonly json: boolean })
  | (Where & { readonly action: "close" | "reopen"; readonly id: SafeId; readonly port: number | null })
  | (Where & { readonly action: "takeover"; readonly id: SafeId; readonly port: number | null; readonly name: string | null; readonly request: string | null })
  | (Where & { readonly action: "name"; readonly id: SafeId; readonly name: string })
  | (Where & { readonly action: "name-from-review"; readonly id: SafeId; readonly review: SafeId });
export type ParsedSession =
  | { readonly state: "ok"; readonly args: SessionArgs }
  | { readonly state: "help" }
  | { readonly state: "bad"; readonly message: string };

export const ACTIONS = ["list", "close", "reopen", "takeover", "name"] as const;
export const USAGE: string;
export function parseSession(argv: readonly string[]): ParsedSession;
```

**`src/cli/session/session-rows.ts`**

```ts
import type { Liveness } from "../../server/sessions/liveness.ts";

export interface SessionRow {
  readonly id: string;
  readonly name: string | null;
  readonly open: boolean;
  readonly closed_at: string | null;
  readonly handoff_rev: number;
  readonly reviews: number;
  readonly unanswered_ready: number;
  readonly liveness: Liveness;
  readonly last_activity_at: string | null;
}
export function sessionRows(options: { readonly dir: string; readonly nowMs: number }): readonly SessionRow[];
export function rowLine(row: SessionRow, nowMs: number): string;
```

**`src/cli/session/take-over.ts`**

```ts
import type { AgentSession, SessionStore } from "../../server/sessions/agent-sessions.ts";
import { handoffRev } from "../../server/sessions/liveness.ts";

export type Taken =
  | { readonly state: "taken"; readonly session: AgentSession }
  | { readonly state: "listening" };
export function takeOver(dir: string, store: SessionStore, asked: { readonly id: string; readonly name: string | null; readonly request: string | null }, nowMs: number): Taken;

export function holdTakeover(store: Pick<SessionStore, "read" | "takeover">, taken: AgentSession): AgentSession {
  const now = store.read(taken.id);
  return handoffRev(now) >= handoffRev(taken) ? taken : store.takeover(taken.id);
}
```

### CLI-3

**`src/server/sessions/monitor-holder.ts`**

```ts
import childProcess from "node:child_process";
import { MONITOR } from "../../contract/agent-liveness.ts";
import { monitorAlive } from "./liveness.ts";
import type { Heartbeat } from "./monitor-files.ts";

const LOOK_LIMIT_MS = 2000;
const CLOCK_SLACK_MS = 2000;

export type RanFor = (pid: number) => number | null;

export function runningForMs(pid: number): number | null {
  if (process.platform === "win32") return null;
  try {
    const said = childProcess.execFileSync("ps", ["-o", "etime=", "-p", String(pid)], { encoding: "utf8", timeout: LOOK_LIMIT_MS, stdio: ["ignore", "pipe", "ignore"] });
    const match = /^(?:(?:(\d+)-)?(\d+):)?(\d+):(\d+)$/.exec(said.trim());
    if (match === null) return null;
    const [days, hours, minutes, seconds] = match.slice(1).map((part) => Number(part || 0));
    return ((((days ?? 0) * 24 + (hours ?? 0)) * 60 + (minutes ?? 0)) * 60 + (seconds ?? 0)) * 1000;
  } catch {
    return null;
  }
}

export function monitorHolds(
  beat: Heartbeat | null,
  rev: number,
  ownPid: number,
  options: { readonly nowMs: number; readonly alive?: ((pid: unknown) => boolean) | undefined; readonly bootedAtMs?: number | undefined; readonly ranFor?: RanFor | undefined }
): number | null {
  const pid = beat?.pid;
  if (beat === null || pid === undefined || pid === ownPid) return null;
  if (!monitorAlive(beat, rev, options.alive, options.bootedAtMs)) return null;
  const wroteAt = Date.parse(beat.at ?? "");
  if (Number.isNaN(wroteAt)) return null;
  const ran = (options.ranFor ?? runningForMs)(pid);
  if (ran === null) return options.nowMs - wroteAt <= MONITOR.HEARTBEAT_FRESH_MS ? pid : null;
  return options.nowMs - ran > wroteAt + CLOCK_SLACK_MS ? null : pid;
}
```

*Ran:* a heartbeat written a minute before the process with its number began: free. One a second old, its process older: held. A dead number: free.

**`src/server/sessions/handed-over.ts`**

```ts
export interface HandedOver {
  readonly at: string;
  readonly handoff_rev: number;
}

export function noteHandOver(dir: string, session: string, handoffRev: number): void;
export function handedOverWithin(dir: string, session: string, handoffRev: number, nowMs: number, windowMs: number): boolean;
```

**`src/cli/watch/watch-args.ts`**

```ts
import type { SafeId } from "../../contract/safe-id.ts";

export interface WatchArgs {
  readonly sessions: readonly [SafeId, ...SafeId[]];
  readonly intervalSeconds: number;
  readonly codex: boolean;
  readonly handoffRevisions: ReadonlyMap<string, number>;
  readonly stateDir: string | null;
}
export type ParsedWatch =
  | { readonly state: "ok"; readonly args: WatchArgs }
  | { readonly state: "help" }
  | { readonly state: "bad"; readonly message: string };

export const USAGE: string;
export function parseWatch(argv: readonly string[]): ParsedWatch;
```

**`src/cli/watch/watch-set.ts`**

```ts
import type { SessionStore } from "../../server/sessions/agent-sessions.ts";

export interface Watched {
  readonly id: string;
  readonly handoffRev: number;
}
export type Ending = "closed" | "taken_over" | "gone";
export type Left = { readonly state: "watching"; readonly dropped: readonly { readonly one: Watched; readonly why: Ending }[] } | { readonly state: "over"; readonly last: Watched; readonly why: Ending };

export interface WatchSet {
  all(): readonly Watched[];
  prune(): Left;
  add(more: readonly Watched[]): void;
  beat(): boolean;
  duplicate(): { readonly one: Watched; readonly pid: number } | null;
  handOver(): void;
  leave(): void;
}
export function createWatchSet(options: { readonly store: SessionStore; readonly first: readonly Watched[]; readonly pid: number; readonly nowMs: () => number; readonly codexThread?: string | undefined }): WatchSet;
```

**`src/cli/watch/wake-line.ts`**

```ts
export const ACTION_REQUIRED = "LAHE ACTION REQUIRED";
export interface WaitingCounts {
  readonly items: number;
  readonly ended: number;
  readonly requests: number;
}
export function wakeLine(counts: WaitingCounts, drains: readonly string[], relaunch: string, codex: boolean): string;
```

**`src/cli/watch/watch-loop.ts`**

```ts
import type { Streams } from "../command.ts";
import type { Drained } from "../status/drain.ts";
import type { WatchSet, Watched } from "./watch-set.ts";

export type HandOver = (line: string, watched: readonly Watched[]) => Promise<boolean>;
export interface WatchLoopOptions {
  readonly dir: string;
  readonly set: WatchSet;
  readonly intervalMs: number;
  readonly drain: (one: Watched) => Promise<Drained>;
  readonly handOver: HandOver;
  readonly queued: boolean;
  readonly more?: (() => readonly Watched[]) | undefined;
  readonly wait: (ms: number) => Promise<void>;
  readonly streams: Streams;
}
export function watchLoop(options: WatchLoopOptions): Promise<number>;
```

**`src/cli/watch/run-watch.ts`**

```ts
import type { Streams } from "../command.ts";
import type { WatchArgs } from "./watch-args.ts";
import type { HandOver } from "./watch-loop.ts";
import type { Watched } from "./watch-set.ts";

export interface QueuedWatch {
  readonly thread: string;
  readonly expected: ReadonlyMap<string, number>;
  readonly more: () => readonly Watched[];
  readonly handOver: HandOver;
  readonly onReady: () => void;
}
export function runWatch(args: WatchArgs, dir: string, streams: Streams, queued?: QueuedWatch): Promise<number>;
```

**`src/cli/watch/codex-registry.ts`**

```ts
import type { Watched } from "./watch-set.ts";

export interface Registry {
  readonly pid: number | null;
  readonly sessions: readonly Watched[];
}
export interface CodexRegistry {
  read(): Registry | null;
  write(registry: Registry): void;
  lock(waitMs: number): Promise<() => void>;
}
export function codexRegistry(dir: string, thread: string): CodexRegistry;
```

**`src/cli/watch/codex-queue.ts`**

```ts
export const QUEUE_LIMIT_MS = 60000;
export type Queued = { readonly state: "taken" } | { readonly state: "refused"; readonly why: string } | { readonly state: "cannot-tell"; readonly why: string };
export function canQueue(env: NodeJS.ProcessEnv): Promise<string | null>;
export function probeThread(thread: string, env: NodeJS.ProcessEnv): Promise<void>;
export function queueWake(thread: string, message: string, env: NodeJS.ProcessEnv): Promise<Queued>;
```

**`src/cli/watch/codex-start.ts`**

```ts
import type { Streams } from "../command.ts";
import type { WatchArgs } from "./watch-args.ts";

export function startCodexWatcher(args: WatchArgs, dir: string, streams: Streams, env: NodeJS.ProcessEnv): Promise<number>;
```

**`src/cli/watch/codex-worker.ts`**

```ts
export function codexWorker(argv: readonly string[]): Promise<number>;
```

### CLI-4

**`src/cli/reviews/review-index.ts`**

```ts
import type { HeldReview, ReviewMeta } from "../../server/store/review-files.ts";

export interface ReviewIndex {
  all(): readonly HeldReview[];
  get(id: string): ReviewMeta | null;
  ownerOf(id: string): string;
  ownedBy(session: string): readonly string[];
  matching(file: string, session: string): string | null;
  newestTarget(session: string, file: string): string | null;
  sessionOf(file: string): string | null;
  again(): void;
}

export function createReviewIndex(dir: string): ReviewIndex;
```

It reads through `review-files.ts`. `again()` reads what changed after a server was asked to write.

**`src/cli/add/add-options.ts`**

```ts
import type { SafeId } from "../../contract/safe-id.ts";

export interface AddOptions {
  readonly target: string;
  readonly isNew: boolean;
  readonly adopt: boolean;
  readonly remove: boolean;
  readonly only: boolean;
  readonly origins: readonly string[];
  readonly source: string | null;
  readonly review: SafeId | null;
  readonly session: SafeId | null;
  readonly port: number | null;
  readonly stateDir: string | null;
}
export type ParsedAdd =
  | { readonly state: "ok"; readonly options: AddOptions }
  | { readonly state: "help" }
  | { readonly state: "bad"; readonly message: string };

export const USAGE: string;
export function parseAdd(argv: readonly string[]): ParsedAdd;
```

**`src/cli/add/target.ts`**

```ts
export type TargetKind = "static" | "static-folder" | "dev-server";

export function classify(target: string): TargetKind;
export function withLoopbackTwins(origins: readonly string[]): readonly string[];
export function originsFor(kind: TargetKind, named: readonly string[], servedByLahe: boolean): { readonly origins: readonly string[]; readonly note: string };
```

**`src/cli/add/pick-review.ts`**

```ts
import type { ReviewIndex } from "../reviews/review-index.ts";
import type { AddOptions } from "./add-options.ts";

export type Picked =
  | { readonly state: "new" }
  | { readonly state: "reuse"; readonly id: string; readonly why: string; readonly adopt: boolean }
  | { readonly state: "refused"; readonly why: string };

export function pickReview(options: AddOptions, facts: {
  readonly dir: string;
  readonly target: string;
  readonly carried: string | null;
  readonly index: ReviewIndex;
  readonly nowMs: number;
}): Picked;
```

**`src/cli/add/record-review.ts`**

```ts
import type { EnsureOptions } from "../server/ensure-server.ts";
import type { Picked } from "./pick-review.ts";

export interface ReviewWrite {
  readonly dir: string;
  readonly port: number;
  readonly session: string;
  readonly origins: readonly string[];
  readonly targetPath: string;
  readonly sourcePath: string | null;
  readonly sourceHint: string | null;
  readonly pagePath: string;
  readonly only: boolean;
  readonly notes: boolean;
}
export type Recorded =
  | { readonly state: "recorded"; readonly id: string; readonly token: string; readonly server: string; readonly unconfirmed: string | null }
  | { readonly state: "failed"; readonly why: string; readonly unanswered: boolean };

export function recordReview(picked: Exclude<Picked, { readonly state: "refused" }>, write: ReviewWrite, options?: EnsureOptions): Promise<Recorded>;
```

**`src/cli/add/remove-line.ts`**

```ts
import type { Streams } from "../command.ts";

export function removeLine(target: string, stateDir: string | null, streams: Streams): number;
```

**`src/cli/add/add-page.ts`**

```ts
import type { Streams } from "../command.ts";
import type { AddOptions } from "./add-options.ts";

export interface Added {
  readonly code: number;
  readonly review: string | null;
  readonly unanswered: boolean;
}
export type ServedBy = { readonly by: "nobody" } | { readonly by: "lahe"; readonly notes: boolean };

export function addPage(options: AddOptions, served: ServedBy, streams: Streams): Promise<Added>;
```

**`src/cli/add/add-text.ts`**

```ts
import type { ScriptTagOptions } from "../../contract/script-tag.ts";
import type { AddOptions } from "./add-options.ts";
import type { Added } from "./add-page.ts";
import type { Recorded } from "./record-review.ts";
import type { TargetKind } from "./target.ts";

export interface AddReport {
  readonly options: AddOptions;
  readonly target: string;
  readonly kind: TargetKind;
  readonly reviewDir: string;
  readonly recorded: Extract<Recorded, { readonly state: "recorded" }>;
  readonly reuseWhy: string | null;
  readonly tag: ScriptTagOptions;
  readonly origins: readonly string[];
  readonly originNote: string;
  readonly placed: string | null;
  readonly served: boolean;
  readonly onlyThisPage: boolean;
}
export function addText(report: AddReport): string;
export type { Added };
```

**`src/cli/review/review-options.ts`**

```ts
import type { AddOptions } from "../add/add-options.ts";

export interface ReviewOptions extends AddOptions {
  readonly name: string | null;
  readonly newSession: boolean;
}
export type ParsedReview =
  | { readonly state: "ok"; readonly options: ReviewOptions }
  | { readonly state: "help" }
  | { readonly state: "bad"; readonly message: string };

export function parseReview(argv: readonly string[]): ParsedReview;
```

**`src/cli/review/notes-path.ts`**

```ts
export type NotesPath =
  | { readonly state: "ready"; readonly file: string; readonly folder: string; readonly created: boolean }
  | { readonly state: "refused"; readonly why: string };

export function prepareNotes(target: string): NotesPath;
```

**`src/cli/review/site-plan.ts`**

```ts
import type { WrittenArtifact } from "../../server/rendering/artifact.ts";
import type { AddOptions } from "../add/add-options.ts";

export interface SiteAsked {
  readonly root: string;
  readonly mode: "folder" | "page-only";
  readonly entry: string;
  readonly mounts: Readonly<Record<string, string>>;
  readonly linked: readonly string[];
  readonly served: "file" | "folder" | "page";
  readonly stamp: boolean;
}
export function planSite(target: string, original: string, rendered: WrittenArtifact | null, options: Pick<AddOptions, "remove" | "origins">, notes: boolean): SiteAsked | null;
```

**`src/cli/review/bind-site.ts`**

```ts
import type { SiteAsked } from "./site-plan.ts";

export type Bound =
  | { readonly state: "bound"; readonly url: string; readonly root: string | null }
  | { readonly state: "failed"; readonly why: string; readonly unanswered: boolean };

export function bindSite(dir: string, port: number, review: string, site: SiteAsked, session?: string | null): Promise<Bound>;
```

**`src/cli/review/others-review.ts`**

```ts
import type { Holder } from "../../server/sites/file-review.ts";
import type { SessionStore } from "../../server/sessions/agent-sessions.ts";
import type { Streams } from "../command.ts";
import type { ReviewOptions } from "./review-options.ts";

export function openOthersReview(facts: {
  readonly dir: string;
  readonly options: ReviewOptions;
  readonly store: SessionStore;
  readonly holder: Holder;
  readonly owner: string;
  readonly target: string;
}, streams: Streams): Promise<number>;
export function ownSessionHint(store: SessionStore, owner: string, session: string | null): string;
```

**`src/cli/review/open-review.ts`**

```ts
import type { Streams } from "../command.ts";
import type { ReviewOptions } from "./review-options.ts";

export type Mode = { readonly kind: "document" } | { readonly kind: "notes"; readonly folder: string };
export function openReview(options: ReviewOptions, mode: Mode, streams: Streams): Promise<number>;
```

**`src/cli/review/retire.ts`**

```ts
import type { Streams } from "../command.ts";

export function retireReview(argv: readonly string[], streams: Streams): Promise<number>;
```

**`src/cli/library/library-address.ts`**

```ts
import type { Ready } from "../../server/store/ready-reading.ts";

export function libraryUrl(ready: Pick<Ready, "port" | "pages">): string;
```

**`src/cli/library/library-args.ts`**

```ts
import type { SafeId } from "../../contract/safe-id.ts";

export type LibraryArgs =
  | { readonly action: "print"; readonly session: SafeId | null; readonly name: string | null; readonly json: boolean; readonly port: number | null; readonly stateDir: string | null }
  | { readonly action: "serve"; readonly request: SafeId; readonly session: SafeId; readonly port: number | null; readonly stateDir: string | null }
  | { readonly action: "answer"; readonly request: SafeId; readonly session: SafeId; readonly status: "done" | "refused"; readonly text: string; readonly stateDir: string | null };
export type ParsedLibrary =
  | { readonly state: "ok"; readonly args: LibraryArgs }
  | { readonly state: "help" }
  | { readonly state: "bad"; readonly message: string };

export const USAGE: string;
export function parseLibrary(argv: readonly string[]): ParsedLibrary;
```

**`src/cli/library/serve-request.ts`**

```ts
import type { Streams } from "../command.ts";
import type { LibraryArgs } from "./library-args.ts";

export type ServeTarget =
  | { readonly state: "serve"; readonly target: string; readonly adopt: string | null }
  | { readonly state: "refused"; readonly why: string };
export interface DescribedForServe {
  readonly kind: string;
  readonly path: string | null;
  readonly verified_path: string | null;
  readonly review: string;
  readonly candidate: string | null;
}
export function serveTarget(described: DescribedForServe | null, uid: number | null): ServeTarget;
export function serveRequest(args: Extract<LibraryArgs, { readonly action: "serve" }>, dir: string, streams: Streams, nowMs: number): Promise<number>;
```

### CLI-5

**`src/cli/install/install-parts.ts`**

```ts
import type { JsonObject } from "../../contract/json-object.ts";
import type { LoginItem, System } from "../../server/system/login-item.ts";
import type { CommandRunner } from "../../server/system/service-manager.ts";
import type { Streams } from "../command.ts";

export interface InstallArgs {
  readonly port: number | null;
  readonly stateDir: string | null;
  readonly port80: boolean;
  readonly laheNames: boolean;
  readonly menuBar: boolean | null;
}
export interface InstallSeams {
  readonly isTTY?: boolean | undefined;
  readonly uid?: number | null | undefined;
  readonly platform?: NodeJS.Platform | undefined;
  readonly home?: string | undefined;
  readonly node?: string | undefined;
  readonly runner?: CommandRunner | undefined;
  readonly label?: string | undefined;
  readonly menubarLabel?: string | undefined;
  readonly clone?: string | undefined;
  readonly arch?: string | undefined;
  readonly ask?: ((question: string) => Promise<string>) | undefined;
  readonly canAsk?: boolean | undefined;
  readonly users?: ((platform: string) => readonly string[]) | undefined;
  readonly waitMs?: number | undefined;
  readonly noticeMs?: number | undefined;
  readonly wait?: ((ms: number) => Promise<void>) | undefined;
  readonly portHolder?: (() => Promise<string | null>) | undefined;
  readonly nameServerPort?: number | undefined;
  readonly pagesPort?: number | undefined;
  readonly rootPaths?: RootPaths | undefined;
}
export interface RootPaths {
  readonly resolver: string;
  readonly rule: string;
  readonly daemon: string;
}
export interface InstallParts extends Required<Omit<InstallSeams, "runner" | "label" | "menubarLabel" | "arch" | "uid" | "isTTY">> {
  readonly streams: Streams;
  readonly uid: number | null;
  readonly runner: CommandRunner | undefined;
  readonly menubarLabel: string | undefined;
  readonly arch: string | undefined;
  readonly system: System;
  readonly dir: string;
  readonly port: number;
  readonly args: InstallArgs;
  readonly record: JsonObject | null;
  readonly item: LoginItem;
}
export type Prepared = { readonly state: "go"; readonly parts: InstallParts } | { readonly state: "done"; readonly code: number };

export const USAGE: string;
export function prepare(command: "install" | "uninstall", argv: readonly string[], streams: Streams, seams: InstallSeams): Prepared;
```

**`src/cli/install/accounts.ts`**

```ts
export function accountsFromDscl(text: string): readonly string[];
export function accountsFromPasswd(text: string): readonly string[];
export function accountsFromUsersFolder(names: readonly string[]): readonly string[];
export function accountsHere(platform: string): readonly string[];
```

**`src/cli/install/address-setup.ts`**

```ts
import type { InstallParts } from "./install-parts.ts";

export interface AddressSetup {
  readonly port_80: boolean;
  readonly forward_rule: string | null;
  readonly port_80_reason: string | null;
  readonly lahe_names: boolean;
  readonly resolver: string | null;
  readonly name_server_port: number | null;
  readonly by_hand: boolean;
}
export function setUpBefore(parts: InstallParts): AddressSetup;
export function setUpAddresses(parts: InstallParts): Promise<AddressSetup>;
export function removeSetup(parts: InstallParts, which: { readonly resolver: boolean; readonly forward: boolean }): Promise<readonly string[]>;
```

**`src/cli/install/login-item-step.ts`**

```ts
import type { JsonObject } from "../../contract/json-object.ts";
import type { InstallParts } from "./install-parts.ts";

export type Loaded = { readonly state: "up" } | { readonly state: "failed"; readonly why: string };
export function loadAndWait(parts: InstallParts, record: JsonObject): Promise<Loaded>;
export function removeLoginItem(parts: InstallParts, why: string): Promise<{ readonly ok: boolean; readonly said: string | null }>;
export function rollBack(parts: InstallParts, before: { readonly serverWasRunning: boolean; readonly rootLeft: readonly string[] }): Promise<void>;
```

**`src/cli/install/icon.ts`**

```ts
import type { InstallParts } from "./install-parts.ts";

export function wantsIconOnly(parts: InstallParts): boolean;
export function addIcon(parts: InstallParts): Promise<boolean>;
export function iconStep(parts: InstallParts): Promise<void>;
export function removeIcon(parts: InstallParts): Promise<boolean>;
```

**`src/cli/install/run-install.ts`**

```ts
import type { Streams } from "../command.ts";
import type { InstallSeams } from "./install-parts.ts";

export function runInstall(argv: readonly string[], streams: Streams, seams?: InstallSeams): Promise<number>;
export function runUninstall(argv: readonly string[], streams: Streams, seams?: InstallSeams): Promise<number>;
```

**`src/cli/reply/reply-args.ts`**

```ts
import type { ReplyStatus } from "../../contract/replies.ts";
import type { SafeId } from "../../contract/safe-id.ts";

export interface Suggestion {
  readonly block: number;
  readonly from: string;
  readonly to: string;
}
export interface ReplyDraft {
  readonly item: SafeId;
  readonly rev: number;
  readonly status: ReplyStatus;
  readonly text: string | null;
  readonly reason: string | null;
  readonly files: readonly string[];
  readonly needsSee: boolean;
  readonly proofread: boolean;
  readonly suggestions: readonly Suggestion[];
}
export interface ReplyWhere {
  readonly review: SafeId;
  readonly agent: SafeId | null;
  readonly session: SafeId | null;
  readonly stateDir: string | null;
}
export type ReplyArgs = { readonly kind: "one"; readonly where: ReplyWhere; readonly draft: ReplyDraft } | { readonly kind: "batch"; readonly where: ReplyWhere };
export type ParsedReply =
  | { readonly state: "ok"; readonly args: ReplyArgs }
  | { readonly state: "help" }
  | { readonly state: "bad"; readonly message: string };

export const USAGE: string;
export function parseReply(argv: readonly string[]): ParsedReply;
```

**`src/cli/reply/reply-rules.ts`**

```ts
import type { JsonObject } from "../../contract/json-object.ts";
import type { ReplyDraft, ReplyWhere } from "./reply-args.ts";

export function draftProblem(draft: ReplyDraft): string | null;
export function proofreadProblem(dir: string, review: string, draft: ReplyDraft): string | null;
export function revWarning(dir: string, review: string, draft: Pick<ReplyDraft, "item" | "rev">): string | null;
export function replyLine(draft: ReplyDraft, agent: ReplyWhere["agent"]): JsonObject;
```

**`src/cli/reply/reply-batch.ts`**

```ts
import type { ReplyDraft } from "./reply-args.ts";

export type ParsedBatch = { readonly state: "ok"; readonly drafts: readonly ReplyDraft[] } | { readonly state: "bad"; readonly why: string };
export function parseBatch(text: string, problem: (draft: ReplyDraft) => string | null): ParsedBatch;
```

**`src/cli/reply/write-replies.ts`**

```ts
import type { ReplyDraft, ReplyWhere } from "./reply-args.ts";

export type Written = { readonly state: "written"; readonly warnings: readonly string[] } | { readonly state: "unknown-review" } | { readonly state: "failed"; readonly why: string };
export function writeReplies(dir: string, where: ReplyWhere, drafts: readonly ReplyDraft[]): Written;
```

**`src/cli/hook/transcript.ts`**

```ts
export const TRANSCRIPT_CAP_BYTES: number = 32 * 1024 * 1024;
export const CHUNK_BYTES: number = 4 * 1024 * 1024;
export interface Claim {
  readonly stateDirs: ReadonlySet<string>;
  readonly takeoverRevs: ReadonlySet<number>;
}
export function scanTranscript(file: string, options?: { readonly capBytes?: number | undefined }): ReadonlyMap<string, Claim>;
```

**`src/cli/hook/stop-decision.ts`**

```ts
export interface StopBlock {
  readonly decision: "block";
  readonly reason: string;
}
export interface StopFacts {
  readonly env: NodeJS.ProcessEnv;
  readonly stateDir: string | null;
  readonly pidAlive?: ((pid: unknown) => boolean) | undefined;
  readonly bootedAtMs?: number | undefined;
}
export function decideStop(payload: unknown, facts: StopFacts): StopBlock | null;
export function blockReason(sessions: readonly { readonly id: string; readonly stateDir: string | null }[], timeoutMs: number): string;
export function maxTimeoutMs(env: NodeJS.ProcessEnv): number;
```

### CLI-6

**`src/cli/main.ts`**

```ts
import type { Command } from "./command.ts";

export type CommandName = "serve" | "review" | "write" | "session" | "add" | "status" | "reply" | "monitor" | "library" | "style" | "install" | "uninstall" | "menubar" | "hook";
export const COMMANDS: Readonly<Record<CommandName, () => Promise<Command>>>;
export const COMMAND_NAMES: readonly CommandName[];
export const USAGE: string;
export function main(argv: readonly string[], env?: NodeJS.ProcessEnv): Promise<number>;
```

Each command loads its module when it runs, with `import()`, so one command does not load the others. `commands/<name>.ts` exports `USAGE` and `run(argv, options?)`.

`bin/lahe.js` changes one line. `require` of an ES module works there on every Node that passes the check above it:

```js
require("../src/cli/main.ts")
  .main(process.argv.slice(2))
```

The exit code goes to `process.exitCode`, as today, so output that is still being written is not cut. A command must leave nothing open that keeps the process alive.

### Checks on strings that become types

| Today | Becomes |
| --- | --- |
| `null` from `probeHealth` | `FoundServer` |
| `{ ok, gone, refusal, unanswered, why }` | `Asked`, a union |
| `{ started, stale, keptForReviewer }` | `Ensured`, a union |
| `/^for /.test(kept)` to choose a colon | `LastClose` |
| options with fields that belong to one action | `SessionArgs`, `LibraryArgs`, `ReplyArgs`, unions by action |
| `{ error }` or `{ file, folder, created }` | `NotesPath` |
| the monitor's reading of printed JSON | `Drained` |

## B5. Security

The rules are D11, D12 and the path rules. **No check is weakened, moved or merged.** One route is new.

### For the owner

| # | Change | Looser or tighter | Recommendation |
| --- | --- | --- | --- |
| 1 (D28) | A new route, `status.read`. It gives the ids of reviews, their sessions, two counts and two times. No token, no path, no word of a page. A signed request: the CLI secret never leaves the command, a browser is refused, the answer is signed too, and a captured request works once | One more route, behind the strictest check there is | **Yes.** Refused: plain `lahe status` asks `review.read` 8 at a time, a drain reads every `meta.json` as today, and `service.json` keeps its list |
| 2 (D34) | `service.json` no longer holds every review's token and origins. They stay in each `meta.json`, 600 as well | Tighter: one file less that opens all reviews | Yes, after 1 |
| 3 (D35) | `lahe add` no longer takes three flags that only `lahe review` meant to pass | Tighter | Yes |
| 4 | **`LAHE-cli-secret-signed-proof`: `site.bind` and `review.retire` still send the secret itself,** to whatever answers on the port. A program that waits on the port while the server is down gets it, and can then have any folder of the person served | not in this slice | Below |

**What point 4 would take.** `signed-ask.ts` can sign any request, and `answerSignedRoute` can check any. The two routes would move from `cli_secret` to `cli_proof` in `src/contract/routes.ts`; `bind-site.ts` and `retire.ts` would call the signed way; `site-check.ts` would go; `summary_routes`' cases for a proof would be written for the two. About a day. The catch: a command from another clone, older than the server, would be refused, so it needs `SERVICE_CONTRACT` raised, and D34 raises it anyway. **Recommendation: yes, with CLI-6, as a commit of its own.** The decision is the owner's.

### What is checked, and a way to show that its test can fail

43 changes were made in copies of today's commands, with the unit files that cover each. 27 were caught, two of them because the test never ended. **16 were not,** and are marked **new**. Other files were not run, so a check marked new may be held by one of them. The builder makes each change in the new module, sees the test fail, puts it back, and hands back this table.

| Check | Protects | Test | The change that must fail it |
| --- | --- | --- | --- |
| **CLI-1** | | | |
| A signal only when `started_at` agrees (X3) | another program | **new**: `service.json` with another start time and the number of a `sleep` | do not compare |
| Another folder's server is not used (X2) | writing into it | `always_on` 153, 193, 288 | take it |
| The Stop hold is asked before a stop (X7) | the person's choice | **new**: the old server still runs. The server's own check stands behind it | do not ask |
| No arguments in the log (X3) | paths | `helper_contract_cli` 118 | write them |
| No request without a limit (X1) | | **new**: a port that accepts and says nothing, for each command | no limit |
| **CLI-2** | | | |
| `--review` of another session (U1) | its owner | **new** | let it through |
| A closed session is not drained | an agent that should stop | `status_command` 584 | let it |
| A queued drain of before a takeover: 6 | the new agent's work | `codex_monitor` 35 | let it |
| Page text under `page`, and with its label in the text (D12) | page text read as an order | `status_command` 234, 354 | leave it at the top; no label |
| `status.read`: each check of a signed route, no token in the answer | S1 | **new**, one for each | drop each |
| A takeover of a session with a listener; only the Library's own request lifts it (V2) | the agent at work | `one_review_per_file` 124, 256 | do not ask; any id |
| **CLI-3** | | | |
| Work of a session that changed hands is not told (M6) | the new agent | `monitor_command` 229 (it never ends) | leave the second look out |
| One monitor (M3) | the same comment worked twice | `monitor_command` 428 (it never ends) | let a second start |
| The thread id's shape (C1) | a path | **new**: `../x` | any text |
| A watcher that was replaced ends (C2) | two watchers | **new** | go on |
| The handoff of a session that is added (C2) | the new agent | `codex_monitor` 244, 261 | do not compare |
| **CLI-4** | | | |
| The server on the port is ours before a token is written (X4) | the token | **new**: a program that answers `{"ok":true}` | any answer |
| Another session's review (R3) | its owner | **new** at `add`: `lahe review` stands before it | let it |
| `--adopt` needs a waiting pick-up (R3) | the same | **new** at `add`. The server checks it too | let it |
| No secret, no `site.bind` | an empty secret sent | **new** | send it |
| Another session's review is not stamped | its record | `one_review_per_file` 98 | stamp |
| `--new` on a file with a review (R6) | one review for a file | `one_review_per_file` 98, 139 | let it |
| Only our own copy of the layer is deleted | a person's file | `add_command` 783 | delete any |
| The page's token is spoken of | a token in a repository | `add_command` 373 | say nothing |
| `library serve`: a script line of its own; two kinds only | any file named in a record | `library_trusted_paths` 125 to 154, `library_serve` 183 | drop each |
| the same: the person's own file; a pick-up, not a launch | | **new**, one for each | drop each |
| `lahe write`: no symlink, one hard link (R7) | another file | `write_command` | follow it; drop it |
| the same: never over a file that appears in between | | **new** | create without `wx` |
| **CLI-5** | | | |
| A terminal, not root (I1); a terminal for `menubar show` | what starts at login | `install_command` 149, 159, `menubar_cli` 80 | drop each |
| Lahe's mark before a file is removed as root (I5) | another program's setup | **new** for the resolver alone: `install_command` 453 stays green | drop it |
| `--agent` is a safe name | a file name | `reply_command` 144 | any |
| `--review` is a safe id | a path | **new**: `../x`. `reviewDir` holds behind it | any |
| A batch is whole or nothing (Y2) | half an answer | `batch_reply_own_answers` 366 | write the good ones |
| The hook: a session that was taken over; a safe id | another agent's session | `hook_stop` 185; the id **new** | drop each |

**Read, and not changed:** a command run with `--port` asks whatever is there; `add_command`'s page holds the token by design; `sudo` runs a script whose text is fixed (SV1).

## B6. Cost

*Ran:* every synchronous `fs` call counted in the commands, on made-up folders of 500 reviews in 60 sessions and 5,000 in 600; a session owns eight or nine. About 750 reads of each command are its own modules. "New" is worked out from the rules, not counted.

| Command | 500 | 5,000 | Grows with | New |
| --- | --- | --- | --- | --- |
| The drain, nothing waiting | 803 reads, 2,415 looks | **5,303 reads, 15,915 looks**, 0.7 s | every review | one signed request, and the session's own |
| `status --session` | 824, 2,482 | 5,324, 15,982 | the same | the same |
| the same, no server | 886, 2,572 | 5,386, 16,072 | the same | one read of each `meta.json` |
| `status` | 2,287 reads, 501 requests | **20,287 reads, 70,853 looks, 5,001 requests; the server: 54,993 reads, 9,982 writes**; 8.8 s with nothing else running | the same, one request at a time | 1 request; 2 reads for each review; the server writes nothing |
| `session list` | 4,598, 8,472 | **43,298 reads, 77,016 looks**, 5.7 s | reviews times five | 1 request, or 2 reads for each review |
| `monitor`, the first look | | 5,372 reads, 21,038 looks | every review | as the drain |
| `monitor`, a quiet look | | 86 reads, 442 looks, 1 listing, 24 ms | the listing; 256 reviews in turn | 1 request and the session's three files |
| `add`, a new page | 804, 3,541 | 5,304, 21,541 | every review | one read of each. One request for "whose is this path" would end that; not worth a route |
| `review`, a new page | 1,825, 8,518 | **15,325 reads, 67,018 looks** | the same, three times | once |
| `hook stop`, one session | | 51 reads | it stops at the first open review | the same |

A plain `lahe status` took 282 to 460 s at 7,300 reviews on a loaded Mac (the board). It is the waiting between requests that grows with load, and there is one left.

**Pin in tests**, by counting: a drain with a server reads no foreign `meta.json`; a quiet look of a monitor reads the same when the other sessions' reviews double (`monitor_cost` 135 has it); `review` reads each `meta.json` once; `status` over 300 reviews with nothing open makes one request.

## B7. Tests

### Old cases, accounted for

66 unit files with 720 cases load or start something of `src/cli/` or `bin/lahe.js`. 88 move, 5 are dropped, 627 stay. New files are under `test/unit/cli/`, `.test.ts`, with a `tsconfig` reference and a line in `package.json`'s `test:unit` pattern, which has it already.

| Old file (cases) | Moves | Dropped, or stays with an edit |
| --- | --- | --- |
| **CLI-1** | | |
| `helper_kept_on_failed_ask` (16) | 343 to `server/ask-server` | the rest: a proxy that breaks requests |
| `session_start_exit` (3) | 45 to `server/stop-server` | **Dropped: 41**, "as long as add.js does": there is one number now. 24: edit, the new sentence |
| **CLI-2** | | |
| `batch_reply_own_answers` (24) | 142, 155, 165, 177, 198, 254, 287 to `status/drain-line` | 206, 219, 245, 266: the command |
| `fix_round_f3_projection` (11) | 151, 164 to `status/drain-line` | |
| `choice_kernel` (25) | 296 to `status/status-text` | 180, 256: edit, the import |
| `lean_agent_output` (18) | 231 to `status/drain-line`; 356 to `status/drain` | |
| `no_stale_excuse` (11) | 146 to `status/open-items`; 235 to `session/session-rows` | |
| `status_command` (49) | 87 to `open-items`; 354, 404 to `status-text`; 674, 678, 694, 718, 735, 747 to `served-at`; 800, 813, 829, 842 to `machine-lines`; 852 to `library-requests` | 35: the command's output |
| `session_list` (7) | 115, 137 to `session/session-rows`; 206 to `session-args` | |
| `session_names` (7) | 68 to `session/session-args`; 88 to `session-rows` | 79, 115 in CLI-4 |
| **CLI-3** | | |
| `monitor_command` (19) | 25 to `watch/watch-args`; 41, 183, 206, 229, 249, 282, 322, 367, 391, 428 to `watch/run-watch`; 450 to `server/sessions/monitor-holder` | 87, 134, 483, 518, 536, 547, 559 |
| `monitor_sessions` (9) | 38 to `watch/watch-args`; 48, 81, 106, 133, 161, 179, 200, 214 to `watch/run-watch` | |
| `codex_monitor` (15) | 100 to `watch/watch-args`; 35, 67, 123 to `watch/codex-worker`; 92, 110, 130 to `watch/codex-start` | 183 to 288: a real worker and a made-up `codex` |
| `lean_agent_output` | 168, 182, 189, 199, 214 to `watch/watch-loop` | **Dropped: 208**, a drain line the monitor cannot read: it reads none |
| `monitor_cost` (12) | | all stay until CLI-6 |
| **CLI-4** | | |
| `agent_sessions` (1) | 19 to `reviews/review-index` | |
| `static_site_folder` (4) | 45, 67 to `add/target`; 98 to `add/add-options`; 110 to `review/site-plan` | |
| `session_fixes` (11) | 281, 292 to `add/target` | the installer and the skill |
| `session_names` | 79 to `review/review-options`; 115 to `review/open-review` | |
| `library_serve` (7) | 76 to `library/library-args` | |
| `library_command_sites` (3) | 69, 85 to `cli/library/library-address` | |
| **CLI-5** | | |
| `install_command` (43) | 275 to `install/accounts` | 149: edit (D32). 886: edit, the constant |
| `batch_reply_own_answers`, `reply_proofread` (6) | 439; 155 to `reply/reply-args` | |
| `hook_stop` (24) | 293, 309 to `hook/transcript`; 337, 356 to `hook/stop-decision` | |
| **CLI-6** | | |
| `always_on` (19) | 53 to `commands/serve` | |
| `monitor_cost` | | **Dropped: 215, 235, 242**, about the list in `service.json`. 227 covers a review that moved |
| **No case moves** | | |
| `add_command` (26), `cli_dispatch` (7), `helper_contract_cli` (2), `helper_freshness` (2), `helper_not_replaced` (3), `helper_self_stop` (3), `install_hook` (13), `library_command` (15), `library_session_autoclose` (14), `markdown_linked_docs` (2), `markdown_review` (1), `menubar_cli` (18), `node_floor` (15), `no_stray_helpers` (9), `one_review_per_file` (9), `reply_command` (12), `review_command` (3), `review_failure_always_on` (2), `review_follows_document` (31), `same_file_same_address` (1), `session_close_always_on` (2), `session_commands` (4), `sites_cli` (7), `status_catalog` (17), `stop_holds` (6), `style_command` (11), `write_command` (15), and those that only use a command as a tool | | |

**Stayed cases that change.** Only these. Another pinned test that fails is a bug in the slice.

| Case | Edit | Part |
| --- | --- | --- |
| `helper_starting` 94, `helper_contract_cli`'s preload | `findServer` | 1 |
| `helper_kept_on_failed_ask` 290 | the sentence for `silent` stays; the command that says it may differ | 1 |
| `menubar_cli` 80; `install_command` 149 | D32's words | 5 |
| `menubar_cli` 166 | reads the imports of `commands/*.ts` and of the folders they use | each |
| `choice_kernel` 392 | `add/add-page.ts` for `add.js` | 4 |
| `add_command` 352, 472, 502, 555; `helper_freshness` 150; `service_helper` 239; `helper_full_disk` 148; `catalog_auth`'s rig | the token from `meta.json` | 6 |
| `contract/routes.test.ts`, `service-contract` | `status.read`; 18 | 2, 6 |

### New cases

The rows marked **new** in B5, the counts of B6, and:

| File | Case |
| --- | --- |
| `commands_on_a_silent_server.test.js` | Every command against a server stopped with `SIGSTOP`: each ends within 30 s, says "did not answer" or prints what the disk has, starts no other, and the server still runs after `SIGCONT` (D20). **Written first: eight fail today** |
| `server/find-server` | The six answers, from six small servers |
| `server/ensure-server` | Slow to start, 20 s of `starting`, exits, loses the port, another folder's server first; the process is left running after the wait (D21) |
| `status/read-reviews` | A log and a `review.json` that give `EMFILE`; the server silent; the server with "unknown review" |
| `status/drain` | Two reviews, one not readable: the items of the other, the name on standard error, 2 (D26). An ended review; a request; each `commit()` after the output |
| `session/take-over` | A rename in another process that lands before, inside and after (D27) |
| `watch/run-watch` | A heartbeat of 46 s and of an hour with a live monitor; the number given to a younger program; two starts at once; each signal (D23). A look that takes 40 s |
| `sessions/liveness` | Just handed over, 119 s, 121 s, 9 and 11 minutes; after a takeover; with work answered since (D24) |
| `watch/codex-queue` | Refused, killed by the limit, slow and then taken; how often it asks in an hour (D36) |
| `sessions/command-block` | A state folder with a space and with a quote (D30) |
| `add/record-review` | A review on disk that the server does not hold: changed through the server, its log written by nobody else (D34) |
| `install/address-setup` | A failed install, then a plain one: port 80 is still on (D31) |

**Traps**

- `ps` in a test sees the test's own process: use `ranFor`.
- A monitor under test must end by itself: give it a `wait` that throws after n looks. Two broken checks made today's tests run for ever.
- `write_command` has four cases that load a `.localhost` name through the system's lookup. They fail on a Linux machine that does not resolve such names, unchanged. Name them in the hand-back if they fail for you.
- Never the real server: `LAHE_PAGES_PORT=0`, a free port, an own folder.

### Browser specs

By name, in Chromium. Put `dist/` back.

| Part | Specs |
| --- | --- |
| CLI-1 | `helper_contract_layer`, `always_on_stale_replace`, `helper_restart_holds` |
| CLI-2 | `status_truth`, `cp1_walk`, `end_review` |
| CLI-3 | `rail_agent_liveness`, `agent_replies`, `catalog_library` |
| CLI-4 | `ac1_walk`, `install_walk_3b`, `static_site_folder`, `markdown_render`, `review_follows_document`, `multi_page_review`, `comments_follow_move`, `r10_offline_fallback`, `file_origin` |
| CLI-5 | `rebuild_not_the_agents_job`, `free_writing_seams` |
| CLI-6 | `ac1_walk`, `ac2_walk`, `ac3_walk`, `cp2_walk`, `helper_restart_holds`, `reload_claim`, and one real session: `lahe review`, a comment, the wake, a reply |

D24 changes a sentence of the rail for two minutes, and none of its looks: no screenshot.

## B8. Old against new

A script outside the repo. Both sides run the same command lines, each on its own copy of the same made-up state folder, with its own server where there is one, one clock where there is a seam, and the same temp paths swapped for a word.

| Part | Input | Must be equal |
| --- | --- | --- |
| 1 | 200 states of a server: none, ours, older contract, older code, a page open, installed, the Stop hold, another folder's, a stranger. Seven commands on each | Output, exit code, was it stopped or started, `helper.log` but for times. Expected: D20 to D22 |
| 2 | 300 folders of 1 to 40 reviews with random items, replies, runs, choices, ended and retired ones; every form of `status`, with and without a server; `session list` | Output byte for byte, exit code, the ledgers. Expected: D26, D28's order of nothing |
| 3 | 2,000 random runs of 30 steps with one clock: a comment, a reply, a look, a relaunch, a takeover, a close, an ending, a request, two sessions | Every line on both outputs, every exit code, `monitor.json`, `delivered.json`. Expected: D23 to D25 |
| 4 | 400 targets: a page, with and without a line, a folder, Markdown, an app; every option; twice each; another session's; with and without a server | Output, exit code, the bytes of the page and of its folder, `events.jsonl` and `meta.json` but for ids and times. Expected: D22, D29, D34 |
| 5 | `install` over 100 records with a made-up `launchctl`; 1,000 replies and batches; 500 transcripts | The commands that were run, `install.json`, reply files, the hook's output. Expected: D31, D32 |
| 6 | Every command line in the docs and the skill, as written | Exit code and output |

**Show that it can fail.** Drop a space in the wake line; take `drained` for `woke`; write the source before the target path. Hand back the counts and the stops.

## B9. Deliberate differences

| # | What changes | Noticed? | If refused |
| --- | --- | --- | --- |
| **CLI-1** | | | |
| D20 | No command waits for ever. Shown for eight | **By an agent, then:** a sentence after 12 to 20 s in place of nothing | no good way |
| D21 | A start has 40 s, more while it says `starting`, and is left running | **By an agent, on a slow machine:** a command that worked, or true words | 15 s |
| D22 | A stranger on the port is named at once. Shown | **By an agent** | |
| D33 | A port is looked at, not taken for an instant | No | |
| D39 | The wait for a quiet moment looks at 50 logs, not at all, again and again | No | |
| **CLI-2** | | | |
| D26 | A drain says what it could not read, and exits 2. Shown | **By an agent, then** | no good way |
| D27 | A takeover holds. Shown | No | |
| D28 | A plain `status` in one request | By its speed. **Security point 1** | 8 at a time |
| D38 | `session list` reads `review.json` | By its speed | |
| **CLI-3** | | | |
| D23 | One monitor: its own timer, the age of the process, a signal takes the heartbeat along. Shown | **By an agent:** no refusal by a dead monitor, no second one by a slow one | each by itself |
| D24 | An agent that was just woken is there. Shown | **By the reviewer:** "agent listening" for two minutes, and a question before a session moves | leave it out |
| D25 | A monitor ends for the four reasons the skill names, and for no other. Shown | **By an agent** | |
| D30 | The wake path is quoted when it must be. Shown | Only with such a path | |
| D36 | Codex has 60 s, and is not asked again every 15 s | **By an agent in Codex:** fewer repeats | 10 s |
| **CLI-4** | | | |
| D29 | Every `meta.json` once for each command. Shown | By its speed | |
| D34 | A review that exists is changed through the server. Its list leaves `service.json` in CLI-6, and `SERVICE_CONTRACT` is 18 | By another clone that is older: "Update this clone" | keep the list |
| D35 | Three flags of `lahe add` that no doc names are unknown options | No | |
| **CLI-5** | | | |
| D31 | A failed install does not forget port 80. Shown | **By the person** | |
| D32 | The words about a terminal | **By an agent** | |

D10 to D19 and D37 are not used.

### Wording that changes, for the owner

| Where | Today | New |
| --- | --- | --- |
| `install`, `uninstall`, no terminal | An agent asks the human to type `! lahe install`. | An agent asks its human to run `lahe install` in their own terminal window. |
| `menubar show`, no terminal | An agent asks the human to type `! lahe menubar show`. | An agent asks its human to run `lahe menubar show` in their own terminal window. |
| `install`'s usage; `docs/CLI.md`, `INSTALL.md` 234, `UPGRADING.md` 67 | an agent asks you to type `! lahe install` | an agent asks you to run it |
| A server that does not answer (`session`, `library`, `serve`, `retire`) | (waits for ever) | the helper on 127.0.0.1:N is there and did not answer (`<tries>`). It was left running, so run the same command again |
| `status`, the review's line | (helper not answering for this review) | the same, but only when it was asked and did not answer |
| `status`, liveness, the server silent | page last seen unknown (no helper is running, so nothing is tracking it) | page last seen unknown (the helper did not answer just now) |
| `status`, a review not read | nothing readable in … | review `<id>` could not be read just now (`<why>`), so what waits in it is not listed. Run this again |
| A start that takes longer | the helper did not start within 15 seconds | the helper has not answered within 40 seconds. It may still be starting: run the same command again |
| `review`, `add`, a stranger on the port | gave up after 15000ms waiting for the helper to answer on … | port N is taken by something that is not a lahe helper. Free it, or use --port `<n>` |
| `status`, the pages port | port 1483 is taken by another program | the same, but not when it is Lahe's own server that is starting |
| A damaged `service.json` | is not there, so it is not this state directory's helper. Free the port, or … | service.json could not be read; the helper writes it again within 15 seconds, so run the same command again |

## B10. Slow, and not broken

| Limit | What it does | When the machine is slow | Verdict |
| --- | --- | --- | --- |
| none, in eight commands | `health`, `review.read`, `review.retire` | Waits for ever (*ran*) | 4 s a try, 12 s in all |
| 4 s, 12 s | asking | The command says that there was no answer, and that it can be run again. Nothing is stopped or written | Kept |
| 15 s, three times | waiting for a start | "did not start", of a server that is up a second later | 40 s, and as long as `starting` |
| 40 s | the same through the login item | The words say it may still be starting | Kept |
| 60 s | waiting for a server to stop | The command fails and says so. `install` has taken the old item away by then: the next run mends it | Kept |
| 120 s | `install` waits for its server | It undoes itself, with the words "did not start the helper" | Kept: SV1's |
| 15 s | the monitor's look, and its heartbeat | Later. The heartbeat has its own timer | Kept |
| **45 s, `monitor.js:230`** | a second monitor may start | It starts, and both wake the agent (*ran*) | Gone where `ps` can tell (D23) |
| **45 s, `codex_monitor.js:92`** | the same for Codex | the same | The same function, one rule |
| 45 s, `liveness.ts` for the rail | "listening" | After that the live process number counts | Kept (SV3a) |
| 2 s | `ps` | Cannot tell: 45 s | New |
| 10 s | `codex queue --help`, the socket | "does not support codex queue", of one that is slow. The sentence says `timed out` | 20 s, and that word |
| 10 s | `codex queue` | Killed, asked again every 15 s; the same wake many times | 60 s, then 5 minutes |
| 10 s | the lock, and the worker's start | "another Codex watcher is still starting; retry this command" | 40 s |
| 10 min | "somebody is listening" after a command | An agent that thinks for longer reads as gone, with no monitor | Kept: the queue's rule |
| 2 min, 10 min | after a hand-over | A slow agent has that long to run its first command | New |
| 2 s in 10 s | a quiet moment | Looks at fewer logs. Not found: the old server is left, and the sentence says so | Kept |
| 10 s | Claude Code's own limit for the Stop hook | The turn ends unguarded | Out |

### Every false statement when everything is up

| # | Says | When it is false | Slowness alone? | New |
| --- | --- | --- | --- | --- |
| 1 | nothing at all | The server is busy (*ran*, eight commands) | **Yes** | Gone (D20) |
| 2 | "no helper is running, so nothing is tracking it" | It is busy, or `service.json` is torn | **Yes** | Gone |
| 3 | "(helper not answering for this review)" | The review could not be found just now | Yes | Stands: true of that request |
| 4 | "the helper did not start within 15 seconds" | It is up at second 16 | **Yes** | After 40 s, and it says "may still be starting" |
| 5 | "gave up … waiting for the helper to answer" | A stranger has the port (*ran*) | No | Gone (D22) |
| 6 | "it is not this state directory's helper" | `service.json` is torn (*ran*) | No | Gone (D7, X10) |
| 7 | "no helper is running for …; start one with lahe serve" (`retire`) | It is busy | **Yes** | Gone |
| 8 | "already has a live monitor (pid N)" | N is another program now (*ran*) | No | Gone where `ps` can tell. Windows: for 45 s |
| 9 | (a second monitor starts without a word) | The first is slow (*ran*) | **Yes** | Gone |
| 10 | "Nobody is listening to that session" | Its agent was woken a moment ago (*ran*) | **Yes** | For 10 minutes, gone |
| 11 | the same | It works for longer than 10 minutes with no command and no monitor | Yes | Stands |
| 12 | a drain that prints nothing | A review could not be read (*ran*) | No | Gone (D26) |
| 13 | "no reviews in …" | The folder could not be listed | No | Gone: 2, with the reason |
| 14 | "no page has connected yet" | A page was seen before the last restart, and has left since | No | Stands: the server knows only its own time. The words say "yet"; nothing better is known |
| 15 | "port 1483 is taken by another program" | It is a Lahe server that is starting | **Yes** | Gone |
| 16 | "taken over explicitly" | A rename put the old number back (*ran*) | Yes, seldom | Gone (D27) |
| 17 | "Codex queue failed; … retried" | Codex took it, late | **Yes** | It says that it cannot tell |
| 18 | "nothing is left installed" | The port-80 forward of an earlier install is there | No | It names what stays |
| 19 | "this Codex CLI does not support codex queue" | It was slow | **Yes** | Gone |

## B11. Order of work

**Six parts.** CLI-1 first. Then CLI-2, 3, 4 and 5. CLI-6 last.

| | CLI-1 | CLI-2 | CLI-3 | CLI-4 | CLI-5 | CLI-6 |
| --- | --- | --- | --- | --- | --- | --- |
| Holds | the server's side of every command | `status`, `session` | `monitor`, Codex | `add`, `review`, `write`, `library` | `install`, `menubar`, `style`, `reply`, `hook` | the entry, the switch, D34's second half |
| Old code | about 910 lines | 2,100 | 929 | 2,877 | 2,104 | 149 |
| Modules | 8 | 18 | 11 | 18 | 12 | 14 |
| Needs | SV7 | CLI-1, SV6a | CLI-2 | CLI-1 | CLI-1 | all |
| Risk | X3, X6 | the drain's bytes | M3, M6 to M9 | R3 to R5 | I2 to I5 | the forwarders |
| Builder | Opus | Sonnet | Opus | Sonnet | Sonnet | Sonnet |

**CLI-2, CLI-4 and CLI-5 can be built side by side,** each from the merge of CLI-1. They touch different old files. CLI-3 waits for `drain.ts`. The manifest and `target_layout.md` conflict by a line each.

*In between,* after each part, every command works: an old file that is not yet done calls the new folders through `require`.

| Part | Steps, each test first, each committed when its tests pass |
| --- | --- |
| CLI-1 | `commands_on_a_silent_server.test.js`. `command.ts`, `clone.ts`, `ask-server.ts`, `find-server.ts`. `stop-server.ts`, `ensure-server.ts`, `port-holder.ts`, `last-close.ts`. The old commands over them: the three starts and the three readings of `service.json` go. Comparison, B5's rows, docs |
| CLI-2 | `open-items.ts`, `drain-line.ts`, the ledgers. `read-reviews.ts`, `which-reviews.ts`, first without the route. `drain.ts`, `run-status.ts`, the text. `session/`. Comparison. Then `status.read`, a commit of its own, after the owner's yes |
| CLI-3 | `monitor-holder.ts` from B4, `handed-over.ts` with `liveness.ts`, `command-block.ts`. `watch-set.ts`, `watch-loop.ts`, `run-watch.ts`. The four Codex modules. Comparison; ten minutes of a real monitor |
| CLI-4 | `review-index.ts`. `add/`, with `add.js` over it. `review/`, `write`. `library/`. Comparison |
| CLI-5 | `reply/`, `hook/`. `install/`. `style`, `menubar`: `commands/*.js` stay as they are until CLI-6, but for D32. Comparison |
| CLI-6 | `src/cli/package.json`, the 13 commands, `main.ts`, `bin/lahe.js`, the forwarders. Every command line of the docs. D34's second half, a commit of its own: the list leaves `service.json`, contract 18. The signed `site.bind` and `review.retire`, if the owner says yes, a commit of its own. The words of B9, one commit, after the owner's yes |

**Linux with Chromium is enough to build all six.** What only a Mac can prove, at the checkpoint: `lahe install` over a loaded item, plain, with `--port-80`, and one that fails (I3, I4, I7); the icon after an install; `portTaken` on the pages port with the port-80 forward on, with a server there and without (when it hangs without one, ask by the bind, as today); `ps`'s answer (B4 reads `etime`, which macOS prints in the same form: read, not run); Codex's real queue; a sleep with a monitor running. What Windows needs: `node bin/lahe.js` only; no `ps`, so D23 falls back to 45 s; the scheduled task ends without a signal; `symlinkSync` of the Codex registry needs a right most accounts lack, so `codex-registry.ts` makes its lock with a hard link of a finished file, which every system has.

**Security review:** `ask-server`, `find-server`, `stop-server`, `signed-ask` and the route, `take-over`, `pick-review`, `record-review`, `bind-site`, `notes-path`, `serve-request`, `address-setup`.

## B12. Docs

### File headers

| File | `read-when` |
| --- | --- |
| `src/cli/command.ts` | Adding a command, or changing what every command is given to print with. |
| `src/cli/clone.ts` | Changing where a command finds this clone's own files, or how it starts another lahe process. |
| `src/cli/server/ask-server.ts` | Changing how a command sends the running server a request and tries again, or when it says that the server did not confirm something. |
| `src/cli/server/find-server.ts` | Changing how a command tells a running server from a busy one, a starting one, another program or none. |
| `src/cli/server/ensure-server.ts` | Changing when a command starts, replaces or leaves alone the running server. |
| `src/cli/server/stop-server.ts` | Changing how a command stops the running server, or when it refuses to. |
| `src/cli/server/last-close.ts` | Changing whether the server stays up when the last agent session closes. |
| `src/cli/server/port-holder.ts` | Changing how a command tells that a port is taken before a server is started. |
| `src/contract/status-answer.ts` | Changing what the server tells lahe status about every review at once. |
| `src/server/http/status-route.ts` | Changing how the server answers lahe status about every review, or one session's. |
| `src/cli/server/signed-ask.ts` | Changing how a command signs a request with the CLI secret, or checks that the answer is the server's. |
| `src/cli/status/status-args.ts` | Changing the options of lahe status. |
| `src/cli/status/which-reviews.ts` | Changing which reviews lahe status reports on, or how it finds a session's reviews without reading every one. |
| `src/cli/status/read-reviews.ts` | Changing where lahe status and lahe monitor read a review from, or what they do when one cannot be read. |
| `src/cli/status/open-items.ts` | Changing which items lahe status, lahe monitor and lahe session list count as work. |
| `src/cli/status/drain-line.ts` | Changing what a drain prints of one item, or how page text is kept apart from the reviewer's words. |
| `src/cli/status/ended-ledger.ts` | Changing how often an agent is told that a review ended. |
| `src/cli/status/library-requests.ts` | Changing what a drain says of the Library's requests, or when a monitor wakes for one. |
| `src/cli/status/drain.ts` | Changing what waits for an agent session, for the drain an agent runs and for the monitor that wakes it. |
| `src/cli/status/served-at.ts` | Changing the address or the served line lahe status prints for a review. |
| `src/cli/status/machine-lines.ts` | Changing the lines at the top of lahe status: the pages port, the login item or the menu bar. |
| `src/cli/status/status-text.ts` | Changing the words lahe status prints for a person. |
| `src/cli/status/run-status.ts` | Changing the order of what lahe status checks and prints, or its exit codes. |
| `src/cli/session/session-args.ts` | Changing the options of lahe session. |
| `src/cli/session/session-rows.ts` | Changing what lahe session list knows of a session, or how much it reads to say it. |
| `src/cli/session/take-over.ts` | Changing when lahe session takeover is refused, or what makes it hold. |
| `src/server/sessions/monitor-holder.ts` | Changing how a command tells a live monitor from a dead one whose process number another program has now. |
| `src/server/sessions/handed-over.ts` | Changing how long an agent counts as there after its monitor gave it work. |
| `src/cli/watch/watch-args.ts` | Changing the options of lahe monitor. |
| `src/cli/watch/watch-set.ts` | Changing which sessions a monitor watches, or when it drops one because it closed or changed hands. |
| `src/cli/watch/wake-line.ts` | Changing the one line a monitor prints when work is waiting. The skill quotes it. |
| `src/cli/watch/watch-loop.ts` | Changing when a monitor looks for work, what it does when it finds some, or why it ended. |
| `src/cli/watch/run-watch.ts` | Changing how a monitor starts: its session checks, its first heartbeat, its signals. |
| `src/cli/watch/codex-registry.ts` | Changing the file that says which sessions a Codex conversation's watcher watches, or the lock around it. |
| `src/cli/watch/codex-queue.ts` | Changing how a wake is handed to Codex, or how long Codex may take. |
| `src/cli/watch/codex-start.ts` | Changing how lahe monitor --codex starts its watcher and returns. |
| `src/cli/watch/codex-worker.ts` | Changing the process that watches for a Codex conversation, or when queued review work does not reach it. |
| `src/cli/reviews/review-index.ts` | Changing how a command finds the review of a file, or the reviews of a session. |
| `src/cli/add/add-options.ts` | Changing the options of lahe add. |
| `src/cli/add/target.ts` | Changing what kind of thing lahe add or lahe review was given: a page, a folder of pages or an app. |
| `src/cli/add/pick-review.ts` | Changing which review lahe add puts a page on, or when it refuses another session's review. |
| `src/cli/add/record-review.ts` | Changing who writes a review that lahe add makes or changes: the command itself, or the running server. |
| `src/cli/add/remove-line.ts` | Changing what lahe add --remove takes out of a page, or which file beside it. |
| `src/cli/add/add-page.ts` | Changing the order in which lahe add settles a review, tells the server and writes the page. |
| `src/cli/add/add-text.ts` | Changing what lahe add prints. |
| `src/cli/review/review-options.ts` | Changing the options of lahe review or lahe write. |
| `src/cli/review/notes-path.ts` | Changing which paths lahe write may create or open. |
| `src/cli/review/site-plan.ts` | Changing which folder a reviewed page's address serves. |
| `src/cli/review/bind-site.ts` | Changing how a command asks the server for a page's address, or proves who it is. |
| `src/cli/review/others-review.ts` | Changing what lahe review says and does about a file whose review belongs to another agent session. |
| `src/cli/review/open-review.ts` | Changing how lahe review and lahe write enroll a document in an agent session, or when a review opens on the wrong page. |
| `src/cli/review/retire.ts` | Changing lahe review retire. |
| `src/cli/library/library-address.ts` | Changing the Library's address as lahe library prints it, or when the address it prints does not open. |
| `src/cli/library/library-args.ts` | Changing the options of lahe library. |
| `src/cli/library/serve-request.ts` | Changing which document lahe library serve may serve for a Library request. |
| `src/cli/install/install-parts.ts` | Changing what lahe install and lahe uninstall check before they touch anything, or a seam their tests use. |
| `src/cli/install/accounts.ts` | Changing how install counts the people with an account on this computer. |
| `src/cli/install/address-setup.ts` | Changing how install sets up port 80 or .lahe, finds what an earlier install left, or takes it out. |
| `src/cli/install/login-item-step.ts` | Changing how install loads the login item, waits for its server, or puts back what was there when that fails. |
| `src/cli/install/icon.ts` | Changing when lahe install adds, keeps or removes the menu bar icon. |
| `src/cli/install/run-install.ts` | Changing the order in which lahe install does its work. |
| `src/cli/reply/reply-args.ts` | Changing the options of lahe reply. |
| `src/cli/reply/reply-rules.ts` | Changing which reply lines lahe reply refuses to write. |
| `src/cli/reply/reply-batch.ts` | Changing what lahe reply --batch accepts on stdin. |
| `src/cli/reply/write-replies.ts` | Changing how reply lines reach a review's reply file. |
| `src/cli/hook/transcript.ts` | Changing how the Stop hook tells which sessions an agent started from its transcript. |
| `src/cli/hook/stop-decision.ts` | Changing when the Stop hook keeps an agent's turn open, or the words it gives the agent. |
| `src/cli/main.ts` | Adding or routing a lahe command, or when a command name is not recognized. |

The 13 `commands/<name>.ts` keep the `read-when` line of today's `commands/<name>.js`, word for word.

### Where the why goes

A new folder doc, **`docs/ongoing/code/cli.md`**. Drafts; adjust them to the code as built.

> ## `server/`: there, busy, or not there
>
> A command that could not reach the server used to take it for gone. It started another, or wrote into a log that the server was writing. A busy machine is not a stopped server. Only a port that nobody listens on says that there is none.
>
> No request is without a limit. Eight commands had none, and an agent that ran one was stuck with it.
>
> **The server is shared.** Every open page and every agent hangs on it. A command replaces it for two reasons only, and says which. It stops it only after it has checked that the process number in the file is that server: after a crash the number may be another program's.
>
> ## `status/drain.ts`
>
> The drain is what an agent acts on, so it must not be quiet about what it could not read. Reading marks nothing: work is listed until an answer lands, so a missed wake costs nothing. An ended review is the one thing that never stops being true, so it is written down who was told.
>
> The marks come after the output. A drain that never reached its reader has told nobody.
>
> ## `watch/`: one monitor
>
> Two monitors give one comment to an agent twice. The file says who watches, and a process number alone does not prove it: the system gives numbers out again. A program that has the number now began after the heartbeat was written.
>
> A monitor ends when it hands work over, and for a while nobody watches and no command has run. The agent is there: it was just woken. That is a fact of its own, with a file of its own. It is not "at work": a rail that said so would hold back the alarm about an agent that died.
>
> It ends for four reasons, and each has a number the host acts on. A file that could not be read is none of them.
>
> ## `watch/codex-*`: Codex
>
> A model turn that waits for a monitor keeps Codex from restarting. So a process waits outside the turn and puts one message into Codex's own queue. When Codex was cut off while it took the message, nobody knows whether it has it. Asking again at once is how an agent gets the same wake ten times.
>
> ## `add/`: who writes the log
>
> Two writers of one log give the same number to two events. The server is the writer of every review that exists. A command writes only a review that it has just made, or when there is no server.
>
> The line goes into a page last. A page that was loaded the moment after must find a server that takes it.
>
> ## `review/notes-path.ts`
>
> Notes are often written in a home folder. Following a symlink there would serve or make a file that nobody named. A second hard link is another file's name.
>
> ## `install/`
>
> What the admin steps set up outlives the record of it. A failed install took the record and left the forward, and every address got its port back. So the files are asked.

Also there: from `add.js` 13 to 71, why the line has two halves; from `status.js` 687 to 762, the ledger; from `reply.js` 11 to 38; from `hook.js` 14 to 41 and 59 to 69; from `install.js` 11 to 38; from `library.js` 12 to 38; from `index.js` 18 to 27, why `wait` is gone.

**Other docs**

| Where | Edit | Part |
| --- | --- | --- |
| `docs/CLI.md` | "When the helper does not answer": all commands. `status` and exit 2. `session takeover`. The monitor's second instance. Codex's retries. D32's words | 1 to 5 |
| `docs/CONTRACTS.md` 1530 to 1750, 1887 to 2068 | The same; `status.read`; `handed-over.json`; `service.json` without its list | 2, 3, 6 |
| `docs/INSTALL.md` 234, `docs/UPGRADING.md` 67 | D32 | 5 |
| `docs/ongoing/CODEX_WAKE.md` | 60 s and the pause; the new paths | 3 |
| `docs/ongoing/SESSION_OWNERSHIP.md`, `docs/diagrams/session_ownership.md`, `agent_workflow.md` | "Is session A's agent listening?" includes one that was just woken | 3 |
| `docs/ongoing/PERFORMANCE.md` 305 to 345 | B6's rows; two open items go | 2, 4 |
| `docs/ongoing/code/server-sessions.md` | The guard against a second monitor; the hand-over | 3 |
| `skills/lahe/references/troubleshooting.md`, `review.md` | One line: a drain that exits 2 named what it could not read; run it again. **The only change to the skill**, and none of its sentences becomes wrong without it | 2 |
| `CLAUDE.md`, "Directory layout" | F1's, not here | |
| `parts/target_layout.md` | The rows of `src/cli/` | each |

# Chapter C: both slices

## C1. The cut

| Part | Holds | After | Side by side with | Builder |
| --- | --- | --- | --- | --- |
| SV7a | a request: door, bodies, Host, routes | SV6d | | Sonnet |
| SV7b | the start, the timers, the stop, `service.json` | SV7a | | Opus |
| CLI-1 | finding, starting and stopping the server, for every command | SV7b | | Opus |
| CLI-2 | `status`, `session`, the route `status.read` | CLI-1 | CLI-4, CLI-5 | Sonnet |
| CLI-4 | `add`, `review`, `write`, `library` | CLI-1 | CLI-2, CLI-3, CLI-5 | Sonnet |
| CLI-5 | `install`, `menubar`, `style`, `reply`, `hook` | CLI-1 | CLI-2, CLI-3, CLI-4 | Sonnet |
| CLI-3 | `monitor`, the Codex watcher, who is listening | CLI-2 | CLI-4, CLI-5 | Opus |
| CLI-6 | the entry, the switch to modules, the shorter `service.json` | all | | Sonnet |

- **Each part merges alone, and every command and the server work after it.** An old file whose turn has not come is JavaScript as it was, and calls what is done. Two of SV7's forwarders and the old command files are what the tests load until CLI-6.
- SV7a and SV7b both edit `index.js`: one after the other.
- The names CLI-3 needs of CLI-2 are in B4. Only `status/drain.ts` and `open-items.ts` must be merged first.
- **Cut further if a part grows:** N3 out of SV7b; `status.read` out of CLI-2; the Codex modules out of CLI-3; `library/` out of CLI-4; D34's second half out of CLI-6. Each is a commit of its own already.
- **The faults that hurt today can go first.** D1, D3 and D20 are small in the old files: about forty lines and three tests. If these slices are weeks away, build those three now, as SV6-0 did for its faults (question 1).

## C2. What was carried in, and where it is settled

| Item | Where |
| --- | --- |
| `request_door.js` folds in; a 413 | A4, Q9, D2 |
| "Library seen" after the answer | D4 |
| One timer step that throws | T3, D3 |
| `retiredAtItsAddress`, `readableBy`, `serverError`, `handlerFor`'s types | `page-addresses.ts`, `answers.ts`, `server-request.ts` |
| A `<name>.lahe` page says "not registered" | N2, N3, H3, D5 |
| `service.json` names every review | D34, in CLI-6. What reads the list today: the monitor, `add`, the tests |
| The wake path without quotes | D30 |
| `monitor` has no signal handler; a reused pid; two rules of 45 seconds | M2 to M5, D23: one function, `monitorHolds`. The Stop hook keeps its own look (K2) |
| An agent looks gone after a hand-over | M9, D24 |
| `status` uses the reader's counts; `add` reads every review | U7, D28; R1, D29 |
| A rename during a takeover | V3, D27 |
| Closing uses `stop-ask.ts` | X8 |
| `lahe install` over a loaded item, and what it says | I3, I4, I6, I7, D31, D32 |
| The secret on `site.bind` and `review.retire` | B5, point 4 |

## C3. The board

| Row | These slices |
| --- | --- |
| `LAHE-too-large-body-413`, `LAHE-lahe-name-reads-not-registered` | settle it (SV7a, SV7b) |
| `LAHE-service-json-lists-every-review`, `LAHE-add-reads-every-review`, `LAHE-plain-status-takes-minutes`, `LAHE-rename-during-takeover`, `LAHE-monitor-handover-gap` | settle it (CLI) |
| `LAHE-install-rollback-loses-port80`, `LAHE-install-bang-has-no-terminal` | settle it (CLI-5) |
| `LAHE-install-over-loaded-item` | SV1 and SV2b did the work. Close it after one install over a loaded item with the icon, on a Mac |
| `LAHE-install-windows-port80-flake` | Its limit of 20 s is 120 s since SV1. Close it |
| `LAHE-limits-under-load-rest` | settle its parts 1, 3 and 4. SV5b1 settled 2. Part 5 is the Mac app's, 6 the tests': they stay |
| `LAHE-work-per-review-on-disk` | settle what is left of it for commands and `service.json`. SV6 has the Library's part |
| `LAHE-helper-boot-storm` | A start reads no log and writes no `review.json` any more. *Ran*, with 5,000 reviews. Close it |
| `LAHE-cli-secret-signed-proof` | make it a day's work; the owner decides |
| `LAHE-stable-addresses-small-followups` | settle one of its four: `lahe review` with a program on the port that drops every connection says so and exits 1 (D20, X2) |
| `LAHE-retire-old-page-servers` | leave it. `retire` and step 16 are the two callers to take out |
| `LAHE-direct-1483-hangs-with-forward`, `LAHE-port-1483-timeout-with-port-80` | leave them. X9 meets them: a connection that hangs counts as taken. B11 has the check |
| `LAHE-tests-reach-the-real-helper` | leave it. The harness's new start file is where a default address of its own would go |
| `LAHE-status-address-without-folder` | leave it: not reproduced. Its home is `status/served-at.ts`, and the six cases that move there are the place for one more |
| `LAHE-agent-name-default`, `LAHE-agent-name-default-partial` | leave them. Then easy: the kind of agent in `session.json`, read in `write-replies.ts` |
| `LAHE-second-reply-replaces-first` | leave it. Then easy: a warning in `reply-rules.ts` |
| `LAHE-stamp-updated-time` | leave it. It belongs in `open-review.ts` |
| `LAHE-page-sets-target-path` | leave it: `review.write`'s (SV5b3). `pick-review.ts` believes the recorded path, as today |
| `LAHE-static-site-folder-port-race` | leave it: a test's port. The command says at once that the port is taken (D22) |
| `LAHE-menubar-connection-reuse`, `LAHE-idle-battery-cost`, `LAHE-bg-reap-setting`, `LAHE-npm-package`, `LAHE-read-agent-session-file`, `LAHE-verification-map-coverage`, `LAHE-agents-treat-status-as-the-answers` | leave them |
| `LAHE-library-quiet-close-no-self-stop`, `LAHE-library-sweep-cost` | SV6b |
| `LAHE-wake-line-lost-on-full-disk` | SV5b3 settled it |
| `LAHE-monitor-quiet-spell`, `LAHE-stop-hook-reads-searched-transcripts`, `LAHE-stop-hook-foreign-session`, `LAHE-hook-known-limits` | out, by the brief. The third limit of the last one, a reused pid, is gone for the commands and stays for the hook |

**Rows to add,** by the orchestrator:

- "The rail counts a monitor's process number as alive when another program has it now." The server's own rule (SV3a) looks at the number only. It ends when that program does, or at a restart. `monitorHolds` would settle it at 11 ms a look, too slow for the rail's path without a memory of the answer.
- "An agent that thinks for more than ten minutes with no monitor and no command reads as gone" (B10, row 11).
- "Four cases of `write_command` need a system that resolves `.localhost` names."

## C4. Questions for the owner

| # | Question | Recommendation |
| --- | --- | --- |
| 1 | Build D1, D3 and D20 now, in the old files? | **Yes.** An agent that runs into a busy server waits for ever today |
| 2 | The new route `status.read` (B5, point 1)? | Yes |
| 3 | Send `site.bind` and `review.retire` signed (B5, point 4)? | Yes, in CLI-6 |
| 4 | Believe the last server's proof of `.lahe` for the first seconds (A5, point 2)? | Yes |
| 5 | The list leaves `service.json`, and an older clone is told to update (D34)? | Yes, after 2 |
| 6 | `lahe serve --origin` without `--review` adds the origin to every review. No doc names it. Refuse it? | Yes: one flag that opens all reviews to an origin is more than anybody asked for |
| 7 | An agent that was just woken counts as there for 10 minutes, and for 2 on the rail (D24)? | Yes |
| 8 | A drain that could not read a review exits 2, and the skill gets one line for it (D26)? | Yes. The items are printed first, so an agent that ignores the number loses nothing |
| 9 | The sentences of A9 and B9? | Yes, as one commit in each slice |
| 10 | A start may take 40 s before a command gives up, and longer while the server says `starting` (D21)? | Yes |

## C5. What was run

On Linux with Node 24, on throwaway copies, with made-up folders. Nothing was run on a Mac or on Windows.

| What | Result |
| --- | --- |
| Today's faults | Each "ran" or "shown" above, on the unchanged code |
| Cost | Every synchronous `fs` call and every request counted, 500 and 5,000 reviews |
| Broken on purpose | 78 changes, 50 caught by the unit files that cover them. Not run: the whole suite, and the browser specs |
| The new signatures | Compiled together under the strict settings; ESLint clean; the real calls of `serve` compiled against them |
| New code that ran | `request-door`, `bodies` and `beat` in today's server: 134 old cases pass, bodies up to 40 MB from Node and Chromium. The layer read before the ports: it exits 1 and leaves nothing. `monitor-holder`, `port-holder`, `ready-reading` and `take-over`'s hold: by themselves, with real processes |
| Only read | Everything about macOS, launchd, `pf` and Windows; Codex's queue; X9's race; what the new code costs |

## Hand-back

**Size.** 102 numbered statements: 41 for SV7, 61 for CLI. Modules: 23 for SV7, 81 for CLI, each under 400 lines. Old cases: 96 move, 5 are dropped.

**The cut.** SV7a, SV7b, CLI-1. Then CLI-2, CLI-4 and CLI-5 side by side; CLI-3 after CLI-2; CLI-6 last. Opus for SV7b, CLI-1 and CLI-3, Sonnet for the rest, on Linux with Chromium.

**What someone would notice**

- No command waits for ever on a busy server. Eight do today (D20).
- A start that fails ends, and says why (D1). A start has 40 s, not 15 (D21). A stranger on the port is named at once (D22).
- `.lahe` pages stop saying "not registered" after one slow check or a restart (D5).
- One server for each state folder (D6). `service.json` is mended (D7).
- A drain that could not read a review says so and exits 2 (D26). A monitor ends only for the reasons the skill names (D25), and there is one of them (D23).
- An agent that was just woken counts as there (D24).
- Plain `lahe status` makes one request, not 5,001 (D28).
- A failed install does not forget port 80 (D31). New words about the terminal (D32).

**Security, for the owner.** A new signed route, `status.read`: yes. A 413 that the page may read: yes. Believing the last proof of `.lahe` for the first seconds: yes. `site.bind` and `review.retire` still send the secret itself; signing them is about a day: yes, in CLI-6. No check is weakened otherwise. 28 of 78 checks that I broke on purpose failed no test that I ran; each has a test named for it.

**Work that grew too fast** (5,000 reviews): `status` 20,287 reads, `session list` 43,298, `review` 15,325, a drain 5,303. `service.json` was 1 MB, written again for each new review.

**Limits changed.** Commands: 4 s a try, 12 s in all. A start: 40 s. Codex: 60 s, then up to 5 minutes between tries. `.lahe`: three silences. The 45 s rule stays only where `ps` cannot tell.

**Questions,** all in C4 with a recommendation; all ten are "yes". Most urgent: build D1, D3 and D20 now, in the old files. Also: the list leaves `service.json`, which makes older clones update (D34); the new sentences (A9, B9); `serve --origin` without `--review` is refused.

**Proved by running:** today's faults marked "ran" or "shown"; the counts; the 78 broken checks; all signatures under the strict settings; the door, bodies and beat in today's server, with 134 old cases; the monitor, port, takeover and `service.json` modules alone.

**Only read:** macOS, launchd, `pf`, Windows, Codex's queue, and what the new code will cost. The library reader is SV6a's; I compiled against a stand-in. No full suite and no browser spec was run. Check on a Mac first: `portTaken` on the pages port with the port-80 forward on.

## Decisions of the orchestrator

These win over the sections above.

1. **D1, D3 and D20 are built now, in the old files,** as a repair of its own (`fix-busy-server-brief.md`). SV7b and CLI-1 carry the behavior and its tests over.
2. **For the owner, asked together on the progress page:** the readable 413 (D2), a proof of `.lahe` that outlives a restart (N3), the route `status.read` (D28), and signed `site.bind` and `review.retire`. Each is a commit of its own, last in its part, until the answer is there.
3. **Settled as recommended:** questions 5 (after question 2), 6, 7, 8 and 10; A5's points 3, 4 and 5.
4. **The sentences of A9 and B9 are the owner's:** one commit in each part, held out until the answer. Where a new behavior has no sentence today (D6, D20, D21, D26), build it with the new sentence and name it in the record: silence there is the fault.
5. **A command that only reads does not fail because the server is silent.** `status`, a drain, a monitor's look and `session list` read the disk then, as they do with no server, and say on standard error that the server did not answer. Only a command that must change something through the server stops, and says that it can be run again.
6. **A monitor never ends because the server is silent or slow,** however long that takes. It looks again.
7. **12 seconds is for one command.** Nothing is stopped, replaced or thrown away because of it, and a command that is run again starts where the last one left off.
8. The cut stands: SV7a, SV7b, CLI-1; then CLI-2, 4 and 5 side by side; CLI-3; CLI-6.

9. **CLI-6 is cut in two.** CLI-6 is the entry and the 13 commands, which F1 needs. CLI-6b is what waits for the owner's answer about the server's security: `status.read` with its four mends (`CLI-2.md`), then the review list out of `service.json` with contract 18, which needs that route, then signed `site.bind` and `review.retire`. CLI-6b does not hold F1 up.
10. **CLI-6 moves no old test case.** T1 rewrites those files and moves each case once, with the table of B7 as its guide.
