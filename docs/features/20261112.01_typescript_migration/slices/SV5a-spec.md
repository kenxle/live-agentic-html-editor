---
read-when: Building or reviewing slice SV5a of the TypeScript migration.
---

# SV5a spec: the Library's queue, launch, page and saved names, rebuilt under `src/server/library/`

Written against `93cece01` (SV1, SV2 and SV3a finished). The build branch must contain it, and SV3b before step 5 (section 1).

SV5a rebuilds the four files behind the Library that no other server slice waits on: the request queue, the launcher, the page and the file of stars and names. Behavior stays as it is, except the differences in section 9. Read `CLAUDE.md`, `docs/ongoing/code/README.md`, `docs/ongoing/code/server-sessions.md`, `docs/ongoing/code/server-store.md` and `docs/ongoing/LIBRARY.md` first.

**Proved or read.** The writer built throwaway versions of all eight modules in a scratch copy. They pass `tsc -b` and ESLint under the repo's own settings. A statement marked *ran* was seen by running old or new code. Everything else was read in the code. Nothing here was run on a Mac.

## 1. Scope

### Old files

| File | Lines | Comment | Blank | Code |
| --- | --- | --- | --- | --- |
| `src/service/catalog_requests.js` | 487 | 134 | 35 | 318 |
| `src/service/catalog_page.js` | 441 | 112 | 27 | 302 |
| `src/service/catalog_launch.js` | 318 | 101 | 23 | 194 |
| `src/service/catalog_store.js` | 173 | 49 | 19 | 105 |
| **Total** | **1,419** | **396** | **104** | **919** |

### New modules, all in `src/server/library/`

| Module | From | Its one job | Lines in the throwaway |
| --- | --- | --- | --- |
| `attach.ts` | `catalog_requests.js` | which agent session gets the Library's requests | 38 |
| `request-file.ts` | `catalog_requests.js` | the lines of `catalog-requests.jsonl`: read, fold, add | 160 |
| `requests.ts` | `catalog_requests.js` | the rules: who may ask, when a request ends, who may answer, what a row shows | 267 |
| `store.ts` | `catalog_store.js` | the only reader and writer of `catalog.json` | 127 |
| `launch-handoff.ts` | `catalog_launch.js` | the folder a new agent starts in, and its first prompt | 103 |
| `launch.ts` | `catalog_launch.js` | opening the Terminal window | 154 |
| `page.ts` | `catalog_page.js` | the page's HTML, its files and its headers | 104 |
| `page-style.ts` | `catalog_page.js` | the page's one inline style | 219 |

All are under the 400 line limit.

### Edits outside the new modules

| File | Edit |
| --- | --- |
| `src/server/sessions/liveness.ts` | `isListening` gains a fifth parameter, `alive: (pid: unknown) => boolean = pidAlive`, and hands it to `monitorAlive`. Every caller of today passes four or fewer. The queue is given the test seam `pidAlive`, and `isListening` has no way to take it |
| `src/contract/agent-commands.ts` | Export `shellWord` (D6). No change to what it does |
| `test/unit/contract/protocol.test.ts:63` | `shellWord` joins the pinned list of names. The bundle's protocol object gains it too, so the orchestrator rebuilds `dist/` |
| `src/cli/commands/library.js:292` | Remove `ANSWER_REFUSAL.expired`: nothing can answer it after D2 |
| `src/service/catalog_actions.js:595` | `monitorLive`, its body in one line, **if question 1 is a yes** (D9) |
| `src/shared/manifest.js:368-397` | The four entries move from `NON_BUNDLE_FILES` to `FORWARDERS`, owner `TypeScript SV5a` |

### Forwarders

```js
// src/service/catalog_requests.js
module.exports = Object.assign({}, require("../server/library/requests.ts"), require("../server/library/attach.ts"));
// src/service/catalog_launch.js
module.exports = Object.assign({}, require("../server/library/launch.ts"), require("../server/library/launch-handoff.ts"));
// src/service/catalog_store.js
module.exports = Object.assign({}, require("../server/library/store.ts"));
// src/service/catalog_page.js
module.exports = Object.assign({}, require("../server/library/page.ts"));
```

Each has a `read-when` line, like the others. `request-file.ts` and `page-style.ts` stand behind no old path. Add `test/unit/server_forwarders_sv5a.test.js`, a copy of `server_forwarders_sv3a.test.js` with this list.

### What SV3b has to do with it

`page.ts` needs the house stylesheet and the fonts. They are in `markdown.js` on this branch, and a `.ts` file may not import a `.js` file. SV3b puts them in `src/server/rendering/doc-style.ts`. The throwaway `page.ts` was compiled against that file from `claude/sv3b-sites-markdown`, and it works unchanged. So steps 1 to 4 can start now. Step 5 needs SV3b merged. If it is not merged by then, stop after step 4 and hand back; do not copy the font list.

### Order of work

Test first. Commit each step when its own tests pass.

1. `attach.ts`, `request-file.ts`, and `isListening`'s parameter
2. `requests.ts`, the forwarder, the queue half of the comparison (section 8)
3. `store.ts`, its forwarder, its half of the comparison
4. `shellWord`, `launch-handoff.ts`, `launch.ts`, the forwarder, their half of the comparison
5. `page-style.ts`, `page.ts`, the forwarder, their half of the comparison
6. The edits in `library.js` and, if agreed, `catalog_actions.js`
7. The "can it fail" table (section 5), docs, browser specs, hand-back

**Do not cut the slice.** It is one builder's work: 919 lines of code in four files that hardly touch each other. **Sonnet** can build it. **Linux with Chromium is enough**, except for the launch itself: the orchestrator presses Launch once on a real Mac before the merge, with `claude` and with a folder that has a space in its name.

## 2. Behavior

**New** marks a difference from today. The D number is in section 9.

### A request's life

| Point | What happens | On disk | The row says | The agent hears |
| --- | --- | --- | --- | --- |
| Asked | The server queues it, after the checks in `catalog_actions.js` | one request line | "Waiting for {agent}." | nothing yet |
| Delivered | The agent's monitor or drain reads it. The queue is not told: `status.js` keeps `catalog-delivered.log`, so a monitor wakes for it once per `handoff_rev` | nothing in the queue file | unchanged | `catalog_requests` on the drain's last line |
| Claimed | **There is no such state.** An agent that runs `lahe session takeover --request` or `lahe library serve` leaves no mark in the queue | nothing | unchanged | |
| Answered | `lahe library answer`, or the server for its own launch | one answer line | "{agent}: {text}" or "{agent} couldn't take it: {text}." | `answered <id>: <status>` |
| Expired | Worked out at each read. The server writes it down the first time it sees it | one expiry line, from the server only | "Not picked up." or "No new agent was launched.", then the reason | It leaves the drain. Nothing tells the agent |
| Withdrawn | **There is no such state.** A person cannot take a request back. Attaching another agent ends it | | | |

SV5a adds neither missing state.

### `request-file.ts`

- **B1.** The file has three kinds of line, and their keys are written in this order: `{id, at, action, review, session, for}`, `{id, answered_at, by, status, text}`, `{id, expired_at, reason}`.
- **B2.** Reading folds the file into one entry for each request, in the order asked. The first request line for an id wins, the first answer wins, the first expiry wins. An answer or expiry for an unknown id is passed over.
- **B3.** An entry keeps its answer and its expiry side by side. The answer decides (B14). **New (D2).** Today whichever line came first won.
- **B4.** A line that is not a JSON object with a text `id` is passed over, and one log line says so: `catalog-requests.jsonl: skipped a torn last line (N characters); the rest of the queue still reads`, or `skipped an unreadable line N (…)`. The same bad line is logged once per queue. A blank line is nothing.
- **B5.** A last line with no newline that is whole JSON counts.
- **B6.** A line with an id and no known shape is passed over in silence. That now covers a request whose action is not `pickup` or `launch`, or whose ids are missing. Nothing writes one.
- **B7.** Adding a line first makes the folder, then ends a half line with `finishLastLine`, then appends one whole line. The module has no copy of that rule. The old bytes are never cut.
- **B8.** A symlinked `catalog-requests.jsonl` throws on read and on write. It is never followed.
- **B9.** The folded file is kept in memory with its inode, size and time. While those three stand, a read is one look at the file and opens nothing. The look comes before the read, so a line that lands between them is read again next time, never missed. **New (D4)**, a cost only.

### `requests.ts`

- **B10.** `append` takes `action`, `review`, `session` and `for`, and nothing else reaches the file, whatever else it was given. A wrong action answers `{ok: false, code: "BAD_REQUEST", message: "action must be one of pickup, launch"}`. An unsafe id answers `… must be a safe id`, checked in the order review, session, for.
- **B11.** One waiting request for each review: a second is `PROTO_REQUEST_PENDING`. Five waiting across the whole Library: the next is `PROTO_QUEUE_FULL`. The first check runs first. Only waiting requests count.
- **B12.** An id is `cq_` and 16 hex characters from `crypto.randomBytes(8)`.
- **B13.** Every rule takes the time as an argument. No function here reads the clock.
- **B14.** The state is: the answer's status if there is an answer; else `expired` if there is an expiry line; else what B15 says now.
- **B15.** A request with neither line ends for the first of these that is true:
  1. `attach_changed`: the attach record is missing or names another session than `for`. Attaching the same session again changes nothing.
  2. `monitor_dead`: the `for` session is closed. Or it is not listening (B16), **and** the request was asked ten minutes ago or more. The ten minutes are **New (D3)**.
  3. `timeout`: 30 minutes or more since it was asked, or a time that cannot be read.

  A request `for` `helper`, the server's own launch, ends only by the third.
- **B16.** "Listening" is `isListening` from `sessions/liveness.ts`: a heartbeat of this `handoff_rev` whose process is alive, however old, or a `lahe` command in the last ten minutes. **New (D1).** Today a heartbeat over 45 seconds old counts for nothing.
- **B17.** The computer's start is taken as `nowMs - os.uptime() * 1000`, so a test with its own clock gets a start that fits it. `bootedAtMs` replaces it.
- **B18.** A queue made with `writeExpired: true` appends the expiry line the first time it sees one. The CLI's queues never write one. Once written, an expiry stands even when its cause is over; only an answer outranks it.
- **B19.** An expiry line that cannot be written is logged once, and the read goes on with the right answer. **New (D5).** Today the whole list fails. *Ran:* with a full disk, `requestFor` throws `ENOSPC`.
- **B20.** `answer` checks in this order: status (`bad_status`), length over 500 characters counted by code point (`too_long`), the id (`unknown`), that `by` is the request's `for` (`not_for`), an answer already there (`answered`, with the first). Then it appends the line.
- **B21.** An expired request can still be answered, once, by the session it was for. **New (D2).** The reason `expired` is gone.
- **B22.** `pendingFor(session)` is the waiting requests whose `for` is that session, oldest first. It is what the drain lists, what `lahe library serve` accepts, and what lets a review from before sessions be adopted. An expired request is not in it, D2 or not.
- **B23.** `confirms(id, session)` answers whether a request stands as the person's yes to taking that session over. It is true while the request waits and names that session. For the server's own launch it stays true after a `done`, until 30 minutes after it was asked. It is false for every other state, an unsafe id and another session.
- **B24.** `requestsAt(now)` reads once and answers a lookup. Each review gets its latest request in the shape of the contract's `ListedRequest`, `reason` included and `null` unless expired. Today `reason` is left out then; `catalog_reader.js` already fills it in.
- **B25.** An answer or an expiry shows for 24 hours after it happened, then the row shows nothing.
- **B26.** `by_name` is the session's cleaned name, else its id, and `the Library` for `helper`. A name is read only for a request that is shown, once per lookup.
- **B27.** `readAttached` answers `null` with no attach record, an unreadable one, or one whose session is not on disk. Else `{session, name, at, watching, closed}`, with `watching` by B16. A closed session never watches.

### `attach.ts`

- **B28.** `writeAttach` writes `{schema: 1, session, at}` whole and renames it into place, so the later of two attaches wins and nobody reads half a record. An unsafe id throws `invalid agent session id "…"`. Only the CLI calls it.
- **B29.** `readAttach` answers `null` for a missing or broken file, another schema or an unsafe id.

### `store.ts`

- **B30.** `catalog.json` holds `{schema: 1, stars, names, session_names}`. A missing file reads as empty. A missing `names` or `session_names` reads as empty.
- **B31.** A file that cannot be read, is a symlink, is not JSON, has another schema, or holds a list where a map belongs answers `{ok: false, code: "PROTO_CATALOG_UNREADABLE", error}`. Every write is then refused the same way and the file's bytes stay.
- **B32.** A write reads the file, changes one entry, and replaces it whole. Entries keep their order. An entry whose value is not text is carried along untouched. An unknown key at the top level, such as an old `reopened`, is gone after the next write.
- **B33.** An unsafe id throws before anything is read.
- **B34.** A name goes through `cleanName`, which already cuts at 80 characters. An empty one removes the entry. The answer carries the name kept, or `null`.

### `launch-handoff.ts`

- **B35.** `launchRoot`: a static row's site root, or that page's folder for a `page-only` site, and `null` for a read-only worktree site; a worktree row's `candidate`; a legacy row's `verified_path`; `null` for a dev server or no review. The review's recorded paths never name it.
- **B36.** `projectFolder(root)` starts at the nearest folder that exists, and walks up to the first one holding `.git`. The walk stops at the home folder, as named or by its real path, without looking in it. With none found it is the starting folder. A folder with a control character is `null`.
- **B37.** `handoffFor` is `null` for a legacy review, a worktree review with no candidate, the `legacy` session and an unsafe session id.
- **B38.** Otherwise it is the contract's `handoffMessage` from the Library, with the request's id. A worktree review adds one paragraph and a `lahe review <candidate> --session <id>` command. Both the path and the state folder are quoted for the shell when they need it. **New (D6).**

### `launch.ts`

- **B39.** Direct launch is on only when the platform is `darwin`, and `enabled` is `true`, or is left out while `LAHE_DIRECT_LAUNCH` is not `off` and the state folder is not under the system's temp folder.
- **B40.** The host is `claude` or `codex`. Anything else, `LAHE_LAUNCH_HOST` included, is `claude`.
- **B41.** `launch` writes `<id>.handoff.txt` and, with a folder, `<id>.folder.txt` under `<state>/launches/`, owner-only, beside and renamed. A symlink at `launches` or at either file refuses the launch. **New (D7).**
- **B42.** It then starts `osascript` with `shell: false`. The arguments are the fixed script, each line after its own `-e`, then the host, then the files. The message and the folder's name are never arguments.
- **B43.** Exit 0 is `Launched {host} in a new Terminal window.`, with a second sentence when there was no folder. A start that fails, or any other exit, is `Couldn't open a Terminal window: {why}`, where why is the first line of stderr, or `osascript exited N`.
- **B44.** Stderr with `(-1712)`, Terminal's "no reply in time", answers `ok: true` and `Asked Terminal to open {host}, and it has not answered yet. Look for the new window before you launch again.` **New (D8).**
- **B45.** It never throws and never rejects. Each finished run writes one log line, `catalog launch <id>: …`.

### `page.ts` and `page-style.ts`

- **B46.** `renderPage(token)` and `securityHeaders()` answer today's bytes. *Ran:* equal to the old ones.
- **B47.** `readAsset(name)` finds a name only by an exact match among `lahe-library.js`, the house stylesheet and its three fonts. Anything else, and a file missing from the clone, is `null`. No part of a name is ever made into a path.
- **B48.** The script's path is spelled here as `dist/lahe-library.js`, because the manifest is JavaScript. `catalog_auth.test.js:469` compares the served bytes with the built file.

## 3. Callers

Checked call by call. Every one works unchanged through its forwarder, except the two edits in section 1.

| Caller | Call | Arguments |
| --- | --- | --- |
| `index.js:615` | `createQueue` | `{dir, writeExpired: true, pidAlive: opts.pidAlive, log}`. `pidAlive` is usually `undefined` |
| `index.js:639` | `createCatalogStore` | `{dir}` |
| `index.js:767` | `securityHeaders` | none. It adds two headers to the object, so each call gives a new one |
| `routes.js:224` | `queue.pendingFor` | `(into, now)`, `into` checked with `isSafeId` first. It reads `review` and `action` |
| `routes.js:843`, `:852` | `renderPage(token)`, `readAsset(request.assetName)` | the name is raw text from the address |
| `catalog_reader.js:156` | `createCatalogStore` | `{dir, readFile}`. It reads `stars`, `names` and `session_names` |
| `catalog_reader.js:1965` | `queueInputs(queue)` | hands on `readAttached`, `requestFor` and `requestsAt` as loose functions, so none may use `this` |
| `catalog_actions.js:53` | `ACTION`, `ACTIONS`, `ANSWER_STATUS`, `LAUNCHER_FOR` | constants |
| `catalog_actions.js:135` | `queue.readAttached(now)` | uses `session` and `watching === true` |
| `catalog_actions.js:160`, `:484` | `queue.append` | `{action, review, session, for}, now`. Reads `ok`, `code`, `message`, `request.id` |
| `catalog_actions.js:508`, `:513` | `queue.answer` | `{id, by, status, text}, now`. The result is not read |
| `catalog_actions.js:112` | `createLauncher` | `{dir, log}` |
| `catalog_actions.js:332`, `:447`, `:512` | `describe()`, `available()`, `launch(request, handoff, folder)` | reads `ok` and `text` |
| `catalog_actions.js:506`, `:511` | `handoffFor(dir, d, request, name)`, `projectFolder(launchRoot(d))` | `d` from `describeReview` |
| `catalog_actions.js:378`, `:401`, `:420` | `setStar(id, starred, iso)`, `setName(id, name)`, `setSessionName(id, name)` | reads `ok`, `code`, `name`. One call for each review in a fold |
| `summary.js` | none of the four | it uses `catalog_reader.js` only |
| `library.js:256`, `:258` | `writeAttach(dir, session, now)`, then `createQueue({dir}).readAttached(now)` | prints the whole answer with `--json`, so `at` and the key order stay |
| `library.js:151`, `:152`, `:304` | `ANSWER_STATUSES` | `indexOf`, `join` |
| `library.js:317` | `createQueue({dir}).answer({id, by, status, text}, now)` | reads `reason`, `request.for`, `first` |
| `library.js:380` | `pendingFor(session, now)`, `ACTION.PICKUP` | |
| `add.js:955` | `pendingFor(session, Date.now())`, `ACTION.PICKUP` | |
| `session.js:546` | `confirms(requestId, sessionId, Date.now())` | id checked first |
| `status.js:921`, `:925`, `:945` | `projectFolder(launchRoot(described))`, `handoffFor(…)`, `pendingFor` or `pending` | |

**Dropped, because nothing outside the old file uses them:** `catalog_requests`: `EXPIRY_REASON`, `STATE`, `REQUEST_KEYS` (one test, section 7), `readAttachRecord` (now `readAttach`). `catalog_launch`: `HOSTS`, `DEFAULT_HOST`, `TEXT`, `scriptArgs`, `underTmp`, and `host` on the launcher (`describe()` has it). `catalog_store`: `SCHEMA`, `FILE`, `NAME_MAX`, and the second cut at 80 characters, which could never do anything. `catalog_page`: `assetUrl`, `CONTENT_SECURITY_POLICY`.

**Kept for now:** `requestFor`. Only tests and the reader's fallback use it. SV6 drops it with that fallback.

**No second spelling.** The states, reasons, actions and the row's shape come from `src/contract/library-list.ts`, which the page already reads. The numbers come from `CATALOG` in `src/contract/library.ts`.

## 4. Module design

SV1's to SV3's rules hold: `fs`, `childProcess` and `crypto` are default imports called through their object; what is read from disk is `unknown` until parsed; stored keys stay as they are. The signatures below are the compiler's own output for the throwaway modules.

### `attach.ts`

```ts
export interface Attach {
  readonly schema: 1;
  readonly session: SafeId;
  readonly at: string | null;
}
export function writeAttach(dir: string, sessionId: string, nowMs: number): Attach;
export function readAttach(dir: string): Attach | null;
```

### `request-file.ts`

```ts
import type { ExpiryReason, HandOver } from "../../contract/library-list.ts";

export type AnswerStatus = "done" | "refused";
export interface RequestLine {
  readonly id: string;
  readonly at: string;
  readonly action: HandOver;
  readonly review: string;
  readonly session: string;
  readonly for: string;
}
export interface AnswerLine {
  readonly id: string;
  readonly answered_at: string;
  readonly by: string;
  readonly status: AnswerStatus;
  readonly text: string;
}
export interface ExpiryLine {
  readonly id: string;
  readonly expired_at: string;
  readonly reason: ExpiryReason;
}
export interface StoredRequest {
  readonly request: RequestLine;
  readonly answer: AnswerLine | null;
  readonly expired: ExpiryLine | null;
}
export type ReadText = (file: string, encoding: "utf8") => string;
export interface RequestFileOptions {
  readonly dir: string;
  readonly log: (line: string) => void;
  readonly readFile?: ReadText | undefined;
}
export interface RequestFile {
  read(): readonly StoredRequest[];
  append(line: RequestLine | AnswerLine | ExpiryLine): void;
}
export function isHandOver(value: unknown): value is HandOver;
export function isAnswerStatus(value: unknown): value is AnswerStatus;
export function createRequestFile(options: RequestFileOptions): RequestFile;
```

### `requests.ts`

```ts
import type { AttachedAgent, HandOver, ListedRequest } from "../../contract/library-list.ts";
import type { AnswerLine, ReadText, RequestLine } from "./request-file.ts";

export const ACTION: { readonly PICKUP: "pickup"; readonly LAUNCH: "launch" };
export const ACTIONS: readonly HandOver[];
export const ANSWER_STATUS: { readonly DONE: "done"; readonly REFUSED: "refused" };
export const ANSWER_STATUSES: readonly string[];
export const LAUNCHER_FOR = "helper";
export const LAUNCHER_NAME = "the Library";

export interface QueueOptions {
  readonly dir: string;
  readonly writeExpired?: boolean | undefined;
  readonly pidAlive?: ((pid: unknown) => boolean) | undefined;
  readonly bootedAtMs?: number | undefined;
  readonly log?: ((line: string) => void) | undefined;
  readonly readFile?: ReadText | undefined;
}
export interface NewRequest {
  readonly action?: unknown;
  readonly review?: unknown;
  readonly session?: unknown;
  readonly for?: unknown;
}
export type Appended =
  | { readonly ok: true; readonly request: RequestLine }
  | { readonly ok: false; readonly code: "BAD_REQUEST"; readonly message: string }
  | { readonly ok: false; readonly code: "PROTO_REQUEST_PENDING" | "PROTO_QUEUE_FULL" };
export interface NewAnswer {
  readonly id?: unknown;
  readonly by?: unknown;
  readonly status?: unknown;
  readonly text?: unknown;
}
export type Answered =
  | { readonly ok: true; readonly answer: AnswerLine; readonly request: RequestLine }
  | { readonly ok: false; readonly reason: "bad_status" | "too_long" | "unknown" }
  | { readonly ok: false; readonly reason: "not_for"; readonly request: RequestLine }
  | { readonly ok: false; readonly reason: "answered"; readonly request: RequestLine; readonly first: AnswerLine };
export type RequestLookup = (reviewId: string) => ListedRequest | null;
export interface AttachedNow extends AttachedAgent {
  readonly at: string | null;
}
export interface RequestQueue {
  append(input: NewRequest, nowMs: number): Appended;
  answer(input: NewAnswer, nowMs: number): Answered;
  confirms(requestId: unknown, sessionId: string, nowMs: number): boolean;
  pending(nowMs: number): RequestLine[];
  pendingFor(sessionId: string, nowMs: number): RequestLine[];
  requestFor(reviewId: string, nowMs: number): ListedRequest | null;
  requestsAt(nowMs: number): RequestLookup;
  readAttached(nowMs: number): AttachedNow | null;
}
export function createQueue(options: QueueOptions): RequestQueue;
```

The heart of it, as it compiled. `within` is `nowMs - then < windowMs`, and false for a time it cannot read. `gone` is asked at most once for each session in one read.

```ts
function goneAt(sessionId: string, nowMs: number): "closed" | "quiet" | null {
  if (readSession(sessionId)?.closed_at) return "closed";
  return listening(sessionId, nowMs) ? null : "quiet";
}

function expiryOf(request: RequestLine, nowMs: number, attach: Attach | null, gone: ReturnType<typeof goneAt> | null): ExpiryReason | null {
  if (request.for !== LAUNCHER_FOR) {
    if (attach?.session !== request.for) return "attach_changed";
    const justAsked = within(request.at, nowMs, AGENT_LIVENESS.RECENT_COMMAND_MS);
    if (gone === "closed" || (gone === "quiet" && !justAsked)) return "monitor_dead";
  }
  return within(request.at, nowMs, CATALOG.REQUEST_EXPIRY_MS) ? null : "timeout";
}
```

`answer` looks the request up in `file.read()`, not in the resolved list: whether it has expired no longer matters to it.

### `store.ts`

```ts
import type { ReadText } from "./request-file.ts";

type ById = Readonly<Record<string, unknown>>;
export interface CatalogData {
  readonly schema: 1;
  readonly stars: ById;
  readonly names: ById;
  readonly session_names: ById;
}
export interface CatalogUnreadable {
  readonly ok: false;
  readonly code: "PROTO_CATALOG_UNREADABLE";
  readonly error: string;
}
export type CatalogRead = { readonly ok: true; readonly data: CatalogData } | CatalogUnreadable;
export type NameWritten =
  | { readonly ok: true; readonly data: CatalogData; readonly name: string | null }
  | CatalogUnreadable;
export interface CatalogStoreOptions {
  readonly dir: string;
  readonly readFile?: ReadText | undefined;
}
export interface CatalogStore {
  read(): CatalogRead;
  setStar(reviewId: string, starred: boolean, at: string): CatalogRead;
  setName(reviewId: string, name: string): NameWritten;
  setSessionName(sessionId: string, name: string): NameWritten;
}
export function catalogPath(dir: string): string;
export function createCatalogStore(options: CatalogStoreOptions): CatalogStore;
```

The values are `unknown` because the file is not checked entry by entry. Dropping a wrong one on read would delete it at the next write.

### `launch-handoff.ts`

```ts
import type { ReviewKind } from "../../contract/library-list.ts";

export interface LaunchSite {
  readonly root?: string | null | undefined;
  readonly mode?: string | null | undefined;
  readonly worktree?: unknown;
}
export interface LaunchedReview {
  readonly kind: ReviewKind;
  readonly site?: LaunchSite | null | undefined;
  readonly candidate?: string | null | undefined;
  readonly verified_path?: string | null | undefined;
}
export interface HandedOver {
  readonly id: string;
  readonly session: string;
}
export function launchRoot(review: LaunchedReview | null): string | null;
export function projectFolder(root: string | null): string | null;
export function handoffFor(dir: string, review: LaunchedReview | null, request: HandedOver, sessionName: string | null): string | null;
```

### `launch.ts`

```ts
import type { SpawnOptions } from "node:child_process";

export type LaunchHost = "claude" | "codex";
export interface Launched {
  readonly ok: boolean;
  readonly text: string;
}
export interface LaunchProcess {
  readonly stderr: { on(event: "data", listener: (chunk: unknown) => void): unknown } | null;
  on(event: "error", listener: (error: Error) => void): unknown;
  on(event: "close", listener: (code: number | null) => void): unknown;
}
export type StartProcess = (command: string, args: readonly string[], options: SpawnOptions) => LaunchProcess;
export interface LauncherOptions {
  readonly dir: string;
  readonly platform?: string | undefined;
  readonly host?: string | undefined;
  readonly spawn?: StartProcess | undefined;
  readonly enabled?: boolean | undefined;
  readonly log?: ((line: string) => void) | undefined;
}
export interface Launcher {
  available(): boolean;
  describe(): { readonly direct: boolean; readonly host: LaunchHost };
  launch(request: { readonly id: string }, handoff: string, folder: string | null): Promise<Launched>;
}
export function createLauncher(options: LauncherOptions): Launcher;
```

### `page.ts` and `page-style.ts`

```ts
export interface AssetSource {
  readonly file: string | null;
  readonly contentType: string;
}
export interface Asset {
  readonly contentType: string;
  readonly bytes: Buffer;
}
export const ASSETS: Readonly<Record<string, AssetSource>>;
export function securityHeaders(): Record<string, string>;
export function readAsset(name: unknown): Asset | null;
export function renderPage(token: string): string;

export const PAGE_STYLE: string;
```

`page-style.ts` is the old list of strings without its comments. Some comments sit at the end of a line of code. The policy's hash is made from `PAGE_STYLE`, so any slip in it changes the header and the comparison stops.

## 5. Security

Decisions D11 (every request proves itself) and D12 (page text is data) of the original architecture stay binding, and so does the Library's amendment in `docs/CONTRACTS.md`. The token, the Host and the other request checks are SV3a's, in `catalog-check.ts`. This slice does not touch them.

**How a launch command is made.** It is `osascript` and a script spelled in the code. A request carries ids only. What may enter:

| Part | Where it comes from | How it gets in |
| --- | --- | --- |
| host | `claude` or `codex` | an argument, `quoted form of` in the script |
| request id | made by the server, checked again | two file names |
| message | the contract's text, a safe session id, the session's cleaned name (never one read off a page), a checked candidate path | a file the script reads, `quoted form of` |
| folder | a record a page cannot write (B35) | a file the script reads, `quoted form of` |

**What a request may carry into an agent's prompt.** Ids. The drain in `status.js` adds the title, path, candidate, folder and hand-off, all classed as data in `src/domain/review-json.ts`. This slice makes two of those values, `folder` and `handoff`, and changes no class.

### Points for the owner

| # | Change | Looser or tighter | Recommendation |
| --- | --- | --- | --- |
| S1 (D6) | The main copy's path in a worktree hand-off is quoted for the shell. *Ran:* today `/repo/my docs/a$(touch x);b.html` gives `lahe review /repo/my docs/a$(touch x);b.html --session …`, which an agent is told to run. The reader refuses quotes, backslashes and control characters in that path, not `$`, `(`, `;` or a space. It takes a file with such a name in the main checkout. A folder with a space in its name breaks the command today | Tighter | Yes |
| S2 (D7) | A symlink at `<state>/launches` is refused. *Ran:* today the message is written wherever it points | Tighter | Yes |
| S3 (D3) | A person's yes to a takeover (`confirms`), and to adopting an old review (`pendingFor`), can live longer after the agent goes quiet: up to ten minutes after the click. It never passes the 30 minutes of today, and still names one session and one request | Looser | Yes. The same agent holds it today for as long as it looks alive |
| S4 (D2) | The session a request was for may answer after it expired. The answer is text on a row. It confirms nothing and adopts nothing | Looser | Yes |
| S5 (D8) | A launch Terminal did not answer counts as `done`, so `confirms` holds for its 30 minutes. Today it is `refused`, and if the window does open, its agent's takeover is refused when another agent is listening | Looser, for a launch the person pressed and confirmed | Yes |

No check is reordered or merged. `quoted form of` and the fixed script stay as they are, and the feature stays.

### Each check, and a way to show its test can fail

The writer made every one of these changes in the throwaway modules and ran the named tests. All failed as they should. **Ten old checks were caught by no old test, or only by a case that changes in this slice.** For nine of them the case marked **new** was written, seen green, then seen red under the change; the tenth is named under the table. The builder does it again on the real modules and hands back the table. Files without a folder are in `test/unit/`; **new** cases go in `test/unit/server/library/`.

| Check | Protects | Test | The change that must fail it |
| --- | --- | --- | --- |
| No shell (B42) | The computer | `launch`: 60 moves there | `shell: true` |
| The message is never an argument (B42) | The same | `launch`: 60, 84 move there | Put `handoff` after the host |
| The host is one of two (B40) | The same | `launch` **new**: `bash -c x` gives `claude` | Take any text |
| A safe request id (B41) | Files outside `launches/` | `launch` **new**: `../x` writes nothing and starts nothing | Drop the check |
| Never from a test's folder (B39) | The person's screen | `launch` **new**: no `enabled`, `darwin`, the variable unset: off under the temp folder, on elsewhere | Drop `!underTmp(dir)` |
| No symlink at `launches` (B41) | Writing elsewhere | `launch` **new**: a planted link refuses, nothing outside | Join both paths by hand: the folder's and the file's. One alone is still caught |
| No hand-off for a legacy review (B37) | An agent sent hunting for a session | `launch-handoff` **new**: legacy with a real session id | Check only for `null` |
| No hand-off without a copy (B37) | The same | `launch-handoff`: 103 moves there | Drop the check |
| A safe session id in the prompt (B37) | The agent's shell | `launch-handoff` **new**: `x; y` gives `null` | Drop `isSafeId` |
| The path is quoted (B38) | The agent's shell | `launch-handoff` **new**: a space, `$(…)` and `;` come out as one word | Join the raw path |
| The walk stops at home (B36) | A dotfiles repository as the project | `launch_folder` 98 | Drop the home test |
| No control character in a folder (B36) | A folder file read as two lines | `launch-handoff` **new**: `a\nb` gives `null` | Drop the test |
| A legacy folder comes from its script line (B35) | A page choosing the folder | `library_trusted_paths` 124, 141, 153 | Use `path` |
| Ids only in the file (B10) | Page text in the queue | `requests`: 70 moves there | Spread the input into the line |
| Safe ids (B10) | Paths and prompts | `requests`: 85 moves there | Drop the check for `review` |
| Five waiting (B11) | An agent flooded by clicks | `requests`: 102 moves; `catalog_routes` 304 | Drop the cap |
| Only the asked session answers (B20) | Another agent's word on a row | `library_command` 243; `requests` **new** | Drop the check |
| One answer (B20) | The first answer | `library_command` 260; `requests`: 257 moves | Drop the check |
| `confirms` names one session (B23) | A listening agent's session | `catalog_launch` 149 | Drop the comparison |
| An answered pick-up confirms nothing (B23) | The same | `requests` **new** | Drop the `LAUNCHER_FOR` test |
| A launch confirms for 30 minutes (B23) | The same | `catalog_launch` 149 | Answer `true` |
| `pendingFor` is one session's (B22) | Adoption by another session | `requests`: 348 moves; `review_adopt` 88; `status_catalog` 145 | Drop the filter |
| A safe attach id (B28) | A path | `attach` **new**: `../x` throws | Drop the check |
| A symlinked queue file (B8) | Appending anywhere | `request-file` **new**: read and write throw, the target stays empty | Drop the look in `state-dir.ts` |
| No framing, no opener (B46) | The token | `library_link_navigation` 40, 117; `catalog_auth` 437 | Drop either header |
| The style by hash (B46) | A script or style from text | `page`: `catalog_page_csp` 24 moves there | Add `'unsafe-inline'` |
| The token is escaped (B46) | The page's markup | `page` **new**: `a"><b>&` | Write it raw |
| Exact asset names (B47) | Any file on the disk | `catalog_auth` 509 | Join the name to `dist/` |
| A broken `catalog.json` stays (B31) | Every star | `store`: 68, 90 move; `catalog_routes` 397, 748 | Start from empty |
| A safe id in `catalog.json` (B33) | The map | `store`: 55 moves there | Take any text |

One guard cannot be shown to fail: `Object.hasOwn` in `readAsset`. Without it `constructor` finds a function that has no file, and the answer is still `null`. Keep it, and do not claim a test for it.

## 6. Cost

Counted, not timed, with every synchronous `fs` call wrapped. *Ran*, old and new. A poll here is `requestsAt`, a lookup for each of 5,000 reviews, and `readAttached`. Four requests wait. 20 were answered in the last day, or all of them where there are fewer.

| What | Requests ever | Sessions | Old | New, first time | New, nothing changed |
| --- | --- | --- | --- | --- | --- |
| The Library's poll, every 15 s | 10 | 10 | 167 calls, 7 KB | 71, 5 KB | 70, 2 KB |
| | 300 | 300 | 2,487 calls, 161 KB | 115, 77 KB | 114, 4 KB |
| | 3,000 | 300 | 24,087 calls, 1.6 MB | 115, 742 KB | 114, 4 KB |
| Pick this up, the queue's part | 3,000 | 300 | 62 calls, 739 KB | | 26, 0.4 KB |
| A monitor's look, a new process each time | 3,000 | 300 | 65 calls, 739 KB | 17, 738 KB | |
| One star, 1,000 stars held | | | 8 calls, 35 KB | 8, 35 KB | |
| The page | | | 0 calls | 0 | 0 |
| Its five files | | | 7 calls, 319 KB | the same | the same |

**What grew too fast.** Every poll read the session record of every review that ever had a request, before it looked at whether that request was still shown. It did so again for each waiting request. D4 ends it: names are read for shown requests only, a session is asked about once, and the file is read when it changed.

What still grows, and stays:

- **The queue file is never shortened.** It is about 250 bytes a request, 740 KB at 3,000. A command reads it whole. Recommend leaving it: a rewrite would need a lock between the server and `lahe library answer`.
- **`launches/` keeps two small files for each launch.** They are what the person's own click did.
- **A star or a rename on a folded row** writes `catalog.json` once for each review in the fold: 30 writes for 30. The loop is in `catalog_actions.js`. SV6 should change the map once and write once.
- **The page's files are sent whole on every load**, because every Library answer is `no-store`. That is a decision of the page's security and stays.

**Pin in tests:** a second poll with nothing changed opens the queue file zero times; a poll with 300 old requests makes no more calls than one with 10; `append` after a read does not read the file again.

## 7. Tests

### Every old case

59 cases in the four files that test these modules directly. 48 move, 1 is dropped, 10 stay. New files are in `test/unit/server/library/`, all `.test.ts`.

**`catalog_requests.test.js`**, 27 cases, all move. The file is emptied to its header and listed for cleanup.

| Lines | To | Edited |
| --- | --- | --- |
| 70, 85, 93, 102, 113, 123, 133 | `requests` | no |
| 147 | `requests` | **Yes (D1, D3).** A live process: waiting at 44,999, 45,000, 45,001 ms and at 20 minutes. Its number gone: waiting until ten minutes after the ask, `monitor_dead` at ten minutes |
| 165 | `requests` | **Yes (D3).** The same, from the first millisecond |
| 173, 186, 196, 212, 220 | `requests` | no |
| 230, 355, 365 | `request-file` | no |
| 242, 275, 285, 298, 348 | `requests` | no |
| 257 | `requests` | **Yes (D2).** Its last part: the late answer is taken and the row shows it |
| 309 | `requests` | **Yes (D1).** Its last line: `watching` is false for a dead process, true for a live one of any age |
| 322, 330 | `requests` | no |
| 340 | `attach` | no |

**`catalog_launch.test.js`**, 15 cases.

| Lines | | |
| --- | --- | --- |
| 51, 60, 84, 95 | Move to `launch` | 51 reads the host from `describe()` |
| 103 | Moves to `launch-handoff` | no |
| 149, 180, 191, 200, 210, 226 | Stay | they drive `catalog_actions.js` or the reader |
| 261, 284, 291, 306 | Stay | they draw the page |

**`catalog_store.test.js`**, 14 cases: 12 calls, one of them run three times.

| Lines | | |
| --- | --- | --- |
| 20, 27, 39, 55, 68 (three), 90, 106, 124, 138, 148 | Move to `store` | no |
| 115 | Moves to `store` | `NAME_MAX` comes from `session-names.ts` |
| 166 | **Dropped** | It checks that two old functions are gone. The type says so |

**`catalog_page_csp.test.js`**, 3 cases (24, 46, 58), all move to `page`.

### Stayed cases that change

Only these. Another pinned test that fails is a bug in the slice. *Ran:* with the throwaway modules, 35 unit files that touch the Library gave nine failures, all listed here or above.

| Case | Edit |
| --- | --- |
| `catalog_routes.test.js:320` | The agent is made dead by its process number (`serve: { pidAlive }`) and not by its heartbeat's age (D1) |
| `catalog_routes.test.js:357` | The six keys spelled out in place of `REQUEST_KEYS` |
| `library_command.test.js:253` | An expired request is answered: exit 0, and the row shows the text (D2) |
| `contract/protocol.test.ts` | `shellWord` |
| `library_session_autoclose.test.js` | One new case, if D9 is agreed: a heartbeat 46 seconds old with a live process keeps the session open |

### Stay as they are, and must pass

`catalog_auth`, `catalog_kept_rows`, `catalog_kind_rule`, `catalog_lifetime`, `catalog_open_owner`, `catalog_opens_script`, `catalog_reader`, `codex_monitor`, `handoff_page_names`, `launch_by_kind`, `launch_folder`, `lean_agent_output`, `library_address`, `library_command_sites`, `library_handoff`, `library_link_navigation`, `library_open_sites`, `library_serve`, `library_trusted_paths`, `manifest_library_files`, `menubar_summary`, `monitor_command`, `one_review_per_file`, `review_adopt`, `session_list`, `status_catalog`, `summary_routes`, `worktree_candidate_safety`.

### New cases

The rows marked **new** in section 5, the three counts in section 6, and:

| File | Case |
| --- | --- |
| `request-file` | An expiry line, then an answer: the answer decides. The other order: the same |
| `request-file` | A half line, then an append: the half line keeps its bytes, the new line reads |
| `requests` | A monitor that stopped for other work, heartbeat removed, last command 20 minutes ago, asked 2 seconds ago: still waiting |
| `requests` | A closed session ends the request at once |
| `requests` | A heartbeat from before the computer started is nobody's, whatever its number |
| `requests` | An expiry that cannot be written: the list answers, one log line, and it is written at a later read |
| `launch` | Each row of B43 and B44, and a start that throws |
| `liveness` (SV3a's file) | `isListening` uses the `alive` it is given |

### Traps

- **A fixed test clock and the real start of the computer.** `isListening` ignores a heartbeat from before the start. With `T0` in the past, the real start would make every heartbeat old. B17 is why it works. A test about a heartbeat minutes old passes `bootedAtMs`, or it fails on a machine that started minutes ago.
- Run single files with `LAHE_DIRECT_LAUNCH=off LAHE_MARKDOWN_ENGINE=marked LAHE_PAGES_PORT=0`.
- A launcher test always passes `spawn`. Nothing may open a window.
- `library_session_autoclose`, `library_command` and `one_review_per_file` start real servers. Count `lahe.js serve` before and after.

### Browser specs

`catalog_library`, `catalog_page`, `catalog_cross_site` and `library_stable_address`, in Chromium. *Ran* on the throwaway modules: 41 passed, 2 skipped (screenshots), 0 failed. No spec changes. `library_drawing` and `library_large` use a made-up server and are not needed. The slice changes nothing drawn, so it needs no screenshot, except the text of D8.

## 8. Old against new

A script outside the repo loads the old modules from a copy of `93cece01` and the new ones, gives both the same input with one clock and one source of ids, and stops at the first difference. Random ids match when `crypto.randomBytes` is replaced on the module's object. The writer's took about 20 seconds.

| What | Input | Must be equal | Writer's count, no difference |
| --- | --- | --- | --- |
| Queue | Random sequences of 30 steps: append, answer, attach, close, reopen, `confirms`, damaged lines, jumps in time to the edge of every limit. Every heartbeat fresh and alive, so D1 and D3 do not show. No answer to an expired request (D2) | Every answer, every log line, the file byte for byte. `reason: null` counts as missing | 352 sequences, 70,573 answers |
| Stars and names | Random sequences with odd ids, long names, broken files | Every answer, the file byte for byte | 150 sequences, 8,884 answers |
| Folder and hand-off | Random folders, one a home folder, odd names; every kind of review | Every answer | 16,000 |
| Launch | Every mix of host, platform, `enabled`, folder, ending and id | The answer, the arguments, the log, the files and their modes | 384 |
| Page | One token with markup in it; every asset and six wrong names | Bytes and headers | equal |

**Show that it can fail.** Four changes, each stopped the writer's script: `<=` for `<` in `within` (stopped at the queue); a name kept without `cleanName` (at the names); no stop at the home folder (at the folders); `form-action` left out of the policy (at the headers).

**The differences, on purpose.** Run each once, old and new, and hand back both answers. The writer's:

| Case | Old | New |
| --- | --- | --- |
| 46 seconds since the heartbeat, process alive | expired, `monitor_dead`, not watching | waiting, watching |
| The same, after its next heartbeat | still expired | waiting |
| The monitor left for other work 2 seconds ago | expired, `monitor_dead` | waiting |
| An answer after 31 minutes | refused, the row stays expired | taken, the row says done |
| An expiry line lands just before the answer's | expired | done |
| Disk full while an expiry is written | throws | expired |
| A worktree path with a space and `$(…)` | raw in the command | one quoted word |
| `launches` is a symlink | one file written outside | refused, none |
| Terminal gives `(-1712)` | "Couldn't open a Terminal window: …" | "Asked Terminal to open claude, …" |

## 9. Deliberate differences

| # | What changes | Who notices |
| --- | --- | --- |
| D1 | A slow monitor still counts as listening while its process lives (B16) | **A person:** the header no longer says an agent "has stopped watching" while it is watching, and Pick this up works. **An agent:** its request does not vanish |
| D2 | An answer is taken after an expiry, and outranks it (B3, B21) | **A person:** a row that said "Not picked up." changes to the answer. **An agent:** `answered …` in place of `has expired` |
| D3 | A quiet agent is given up on ten minutes after the ask at the earliest (B15) | **A person:** a killed agent's row says "Waiting for {agent}." for up to ten minutes. Today it is the next poll. The header says at once that the agent stopped watching. Attaching another agent ends the wait. **An agent** started again in that time gets the request; today it is lost |
| D4 | Less reading (B9, B26) | No |
| D5 | A full disk no longer empties the Library (B19) | A person, only then |
| D6 | The main copy's path is quoted when it needs it (B38) | An agent: a path with a space works |
| D7 | A symlink at `launches` refuses the launch (B41) | No |
| D8 | Terminal too slow to answer is not called a failure (B44) | A person, in that case |
| D9 | The 15-second sweep does not close a Library session under a slow monitor. **Only if question 1 is a yes** | An agent: its session is not closed while it waits |

**Leaving one out.** D1: ask `livenessFrom` in place of `isListening`. D2: `answer` looks in the resolved list and the first line wins again. D3: drop `justAsked`. D6 to D8 are one line each. Give D2, D3 and D8 a commit of their own.

**One text changes:** B44's sentence is new. The contract's and the page's wording does not change.

## 10. Slow, and not broken

"Slow" is a processor load of 50 to 90.

| Limit | Where | When the machine is slow | Result |
| --- | --- | --- | --- |
| 45 s | the heartbeat, for the queue and the header | Today a loop over 45 s loses the request for good | Gone (D1) |
| 10 min | the last command counts as listening; now also the ask itself | An agent that works on a pick-up with no `lahe` command and no monitor for ten minutes looks gone. The request ends, but its answer is taken later (D2) | Stands |
| 30 min | a request | Work can outlast it. The answer is still taken (D2). After it, `serve` and a confirmed takeover are refused, and the person presses again | Stands. It is how long a click counts as a yes |
| 24 h | how long an answer shows | none | Stands |
| 5 waiting | the queue | Slow agents fill it sooner. Open still opens and says why nobody was asked | Stands |
| 15 s | the page's poll, from the last answer; the server's sweep | A slow answer delays the next. Nothing overlaps | Stands |
| 120 s | how long `osascript` waits for Terminal. The system's own limit, known and not run here | Terminal opens the window late, or a permission question is still on the screen | An honest sentence (D8) |
| none | the launcher's wait for `osascript`, reading and writing files | Nothing gives up | Stands |

Nothing in these files retries, and nothing is started over.

### What the Library can say that is not true

| Says | When it is false | Slowness alone? | New |
| --- | --- | --- | --- |
| "{agent} is attached but has stopped watching", and `PROTO_NO_AGENT` | The monitor's loop passed 45 s | **Yes** (*ran*) | Fixed, D1 |
| The same | The monitor stopped to hand over a comment, and the agent has not run its drain yet. The heartbeat is gone and the last command is old | **Yes**, for the seconds or minutes between | **Not fixed here.** `lahe monitor` should record the hand-over as activity whenever it exits with work, as it already does for a Library request. CLI slice |
| "Not picked up. {agent} stopped watching before it answered." | Either of the two above, and it was written down for good | **Yes** (*ran*) | Fixed, D1 and D3 |
| The same | The agent took the request and worked ten minutes without a command | **Yes** | Said until the answer comes, then corrected (D2) |
| "Not picked up. {agent} didn't answer." | The agent took it and needed over 30 minutes | **Yes** (*ran*) | The same (D2) |
| The agent hears `answered`, the row says expired | The server wrote the expiry between the command's look and its line | **Yes**, a small window (*ran*, by placing the lines) | Fixed, D2 |
| "Couldn't open a Terminal window" | The window opened after Terminal's reply was given up on | **Yes**, read, not run | Fixed, D8 |
| "No new agent was launched. the Library didn't answer." | The server stopped while `osascript` ran. The window may be open, and its agent's takeover works | No: a restart | Not fixed. The words are the page's. Rare. Leave it |
| A session card's "not listening", and no question before its session is moved | The monitor's loop passed 45 s | **Yes** | **SV6** (below) |
| The Library's own session is closed, and its monitor told not to start again | The same, after 30 minutes with no command | **Yes** (*ran*) | D9, or SV6 |

### What SV6 must do to agree with the queue

- `presenceOf` in `catalog_reader.js` calls `livenessFrom`, whose `presence` still uses 45 seconds. A heartbeat for which `monitorAlive(beat, handoffRev(session), pidAlive, start)` is true must give `listening`. `start` is `nowMs - os.uptime() * 1000`, as in B17. A person then sees one agent described one way in the header and on its card.
- It matters for more than words. `watchedByAnother` in `catalog_actions.js` reads that presence. Until SV6, a slow agent's session is moved with no question asked.
- `working` stays two minutes. `agentOf`'s look at the `primary` session goes through the same function.
- `monitorLive` in `catalog_actions.js`, if D9 did not change it.
- `catalog_reader.test.js` 475, 484, 782, 791, 802 and 811, and `catalog_routes.test.js` 576, 589, 605 and 699, rest on 45 seconds. They pass with this slice as they are.

## 11. The board

Every open row that touches the Library, its requests or launching.

| Row | This slice |
| --- | --- |
| `LAHE-limits-under-load-rest` (1) | Settles the half about a pick-up that expires. The second monitor is the CLI slice's |
| `LAHE-work-per-review-on-disk` | Settles the queue's part of a poll. The list itself, 1.1 s and 6 MB, is SV6's |
| `LAHE-library-sweep-cost` | Leaves it. By the code the sweep already reads only files that moved, so the row looks done. The orchestrator can close it |
| `LAHE-library-quiet-close-no-self-stop` | Leaves it. It is in `catalog_actions.js`, SV6 |
| `LAHE-library-dismiss-and-hide` | Makes the hide half easier: one more map in `CatalogData` and one setter |
| `LAHE-one-home-for-styles` | Makes it easier: the page's colors are in one file. The copied accent stays |
| `LAHE-title-recorded-late` | Leaves it |
| `LAHE-firefox-library-nav-hang`, `LAHE-catalog-cross-site-webkit-flake`, `LAHE-stable-addresses-three-browser-followup` | Leaves them. Nothing here holds a page load back |
| `LAHE-verification-map-coverage` | Leaves it |
| `LAHE-agent-name-default` | Leaves it. A row names an agent by its session's name, else its id |

**Rows to add**, by the orchestrator: `lahe monitor` records activity on every exit with work (CLI); a star on a fold writes once (SV6).

## 12. Docs

Every new `.ts` file has the one header:

| File | `read-when` |
| --- | --- |
| `attach.ts` | Changing which agent session the Library hands its requests to, or the file that says so. |
| `request-file.ts` | Changing a line of catalog-requests.jsonl, or how a damaged one is read. |
| `requests.ts` | Changing the Library's request queue, when a request expires, who may answer one, or when Pick this up requests are lost or stale. |
| `store.ts` | Changing what the Library remembers, such as stars and names, across helper restarts. |
| `launch-handoff.ts` | Changing the folder a launched agent starts in, or the hand-off message it gets as its first prompt. |
| `launch.ts` | Changing how the Library starts a new agent in a Terminal window, or when Launch does nothing. |
| `page.ts` | Changing the Library page's HTML, the files it may load, or its response headers. |
| `page-style.ts` | Changing how the Library page looks: its colours, spacing, menus or phone layout. |

### `docs/ongoing/code/server-library.md` (new)

Draft. Adjust it to the code as built.

> read-when: Changing a file in src/server/library/, or working out why a Library request expired or a launch did nothing.
> not-for: What the Library does for a person; see ../LIBRARY.md.
>
> # `src/server/library/`: the Library's server side
>
> ## `requests.ts` and `request-file.ts`: the queue
>
> **Why the server keeps its own queue.** Pick this up and Launch are not review items. `review.json` writes only known item fields, and any page that holds a review's token could forge one. So they have a file of their own, and only the server and `lahe library answer` write it.
>
> **Ids only.** No text from a page reaches this file. The drain looks the document up and marks what it adds as data.
>
> **Expiry is worked out on every read.** The server writes it down once, so the file stays the one record. The CLI computes the same answer and writes nothing.
>
> **Slow is not gone.** The queue used to believe a heartbeat for 45 seconds. A monitor writes one each loop, and a loop on a busy machine takes longer. The request was then marked dead for good while the agent sat waiting for it. A live process counts now, however old its heartbeat.
>
> **Ten minutes from the ask.** A monitor exits to hand over work and takes its heartbeat with it. Until the agent runs its next command, nothing says it is there. The agent was listening when the request was made, or it could not have been made, so the ask counts like a command. A closed session gets no such time.
>
> **An answer outranks an expiry.** Two processes write the file with no lock, so an expiry can land just before an answer. And an agent can need longer than 30 minutes. What it says it did is true whenever it says it. An expired request still confirms no takeover and adopts nothing.
>
> **The kept fold.** The file only grows, so inode, size and time say whether it changed. Before, each poll read the session record of every review that ever had a request.
>
> **A launch the server runs itself is `for` `helper`.** No agent's drain sees it and no attach ends it. The server answers when the window opens, and the new agent's takeover comes after, so that request confirms for its 30 minutes.
>
> ## `attach.ts`
>
> Its own file, because the CLI writes it and the server writes `catalog.json`. A star and an attach can never overwrite each other.
>
> ## `store.ts`
>
> **A broken file is never replaced.** Starting again from empty would silently throw away every star. A name is what the person calls a row. It never goes into a drain, a hand-off or anything an agent reads.
>
> ## `launch.ts` and `launch-handoff.ts`
>
> **Why a button may start a program.** The command is fixed: `osascript` and a script spelled in the code. The message and the folder go through files, and `quoted form of` makes each one word for the new shell. The skill gives agents the same script; `launch_folder.test.js` pins its copy.
>
> **The folder never comes from the review's own record.** `source_path` and `target_path` are text a page can write. The walk up to `.git` stops at the home folder: a dotfiles repository there is nobody's project.
>
> **Two off switches.** A unit test once opened a real window with a real agent in it. `LAHE_DIRECT_LAUNCH=off` is one. A state folder under the temp folder, which only a test has, is the other.
>
> **Terminal's silence is not a failure.** Error -1712 means Terminal got the request and did not answer in time. The window may still open.
>
> ## `page.ts` and `page-style.ts`
>
> **The token lives in one place,** a meta tag. The policy forbids inline script, so that is where the page's script can read it. It is in no file, log or health answer.
>
> **Files are a fixed list, looked up by exact name.** Nothing in a request becomes a path.
>
> **The style is inline and allowed by its hash,** so no other inline style or script runs. Its colours have `--lib-*` names that point at the shared tokens, which must not be redefined. The dark palette points the same names elsewhere. Two status colours only: attention and quiet, and every dot has a word beside it.

Carry over the other layout reasons in `PAGE_STYLE`'s comments as a short list: the doubled class on the dialog, the separators that wrap with their item, the menu that floats so the column does not widen, the brandmark's ring in dark mode.

### Other docs

| Where | Edit |
| --- | --- |
| `docs/ongoing/LIBRARY.md`, "Where it lives", "Stars and renames", "Open, Pick this up, Launch" | The new paths |
| `docs/ongoing/LIBRARY.md`, "The request queue" | The expiry rules of B15; an answer after an expiry |
| `docs/CONTRACTS.md:1341`, `:1970-1980` | The page's path; the refusals of `answer`; the expiry rules |
| `docs/CLI.md:41`, `:251` | The same two rules |
| `skills/lahe/references/library.md:35` | "A request expires ten minutes after it was asked if you have run no monitor and no lahe command since, if another agent attaches, or after 30 minutes with no answer. Answer it even if it expired." Then `npm run install-skills` is the owner's |
| `docs/diagrams/session_ownership.md:119`, `:130` | The expiry label; the launcher's path |
| `docs/ongoing/code/server-store.md`, `finishLastLine` | Drop the sentence about the queue's own copy |
| `docs/ongoing/code/server-sessions.md`, `liveness.ts` | The queue uses the shared rule; the card's presence is SV6's |
| `docs/ongoing/ARCHITECTURE.md:93`, `docs/ongoing/STYLE_GUIDE.md:314`, `:339`, `playwright.config.js:6` | Paths |
| `docs/ongoing/PERFORMANCE.md` | One row: the queue's part of a poll, section 6 |
| `parts/target_layout.md:76-79` | The eight modules |

Run `npm run docs:tests` at the end.

## 13. Open questions

1. **D9: fix the sweep here, in one line of a file SV6 owns?** Recommend yes. *Ran:* a Library session with a live monitor whose heartbeat is 46 seconds old, and no command for an hour, is closed, and its monitor is told not to start again. With `agentSessions.monitorAlive(sessions.readMonitor(id), agentSessions.handoffRev(session), pidAlive, nowMs - os.uptime() * 1000)` it stays, and all 13 cases of `library_session_autoclose` pass.
2. **S1 to S5, for the owner.** Recommend yes to all five. S3, S4 and S5 loosen something.
3. **D3's ten minutes.** Recommend them. A shorter time brings back the lost request on a busy machine. The price is a row that says "Waiting" for a killed agent.
4. **Should a request the monitor has delivered wait the full 30 minutes?** `catalog-delivered.log` would say so. Recommend no: D2 already takes the late answer, and it would be a second file to agree with.
5. **A mark for "taken"**, so a row could say an agent has started. It would need a fourth line in the file and an edit to two commands. Recommend a board row, not this slice.
6. **A person cannot withdraw a request.** Recommend leaving it.

## Builder's hand-back

Besides the usual: the table of section 5 with what happened at each row; the counts of section 8, its four stops and both answers for each difference; the counts of section 6, old and new; the browser specs; skipped cases by name; `lahe.js serve` before and after; and any statement here that turned out wrong.

## Hand-back

**Size.** 48 numbered statements. 8 modules for 4 files (919 lines of code). 59 old cases: 48 move, 10 stay, 1 dropped.

**What someone would notice**

- A slow monitor counts while its process lives. The header no longer says such an agent stopped watching, and its request no longer dies (D1).
- An answer is taken after an expiry, and the row shows it (D2).
- A killed agent's row can say "Waiting" for up to ten minutes after the click (D3).
- A full disk no longer empties the Library (D5).
- A main copy's path with a space works in a hand-off (D6).
- Terminal too slow to answer is not called a failed launch (D8, the one new sentence).

**For the owner (security).** S1 and S2 tighten: a path is quoted for the shell in an agent's prompt (`$(…)` goes through raw today), and a symlinked `launches` folder is refused. S3, S4 and S5 loosen: a click can count as a yes a little longer for an agent gone quiet, never past today's 30 minutes; a late answer is taken; an unanswered launch still confirms its own takeover. I recommend all five.

**Tests that could not fail.** Ten existing guards had no test that caught their removal, or only one that changes here. Nine get a new case.

**Work that grew too fast.** Each poll read the session record of every review that ever had a request: 24,087 file calls at 3,000 requests. Now 114.

**Limits changed.** The queue's 45 seconds is gone. The ten minutes also counts from the ask. The rest stand.

**Not fixed here.** A session card still uses 45 seconds, so a slow agent's session can be moved with no question asked (SV6). `lahe monitor` leaves a gap when it hands over a comment (CLI slice).

**Open questions, with my recommendation**

1. Fix the sweep that closes a Library session under a slow monitor, one line in SV6's file: yes.
2. S1 to S5: yes, the owner's word.
3. Ten minutes in D3: yes.
4. Wait 30 minutes once delivered: no.
5. A "taken" mark: a board row.
6. Withdrawing a request: leave it.

**Cut and builder.** Do not cut. One Sonnet builder, on Linux. The page (step 5) needs SV3b merged; steps 1 to 4 do not. Someone presses Launch once on a real Mac before the merge.

**Proved by running.** Throwaway modules that compile and lint under the repo's settings; 35 unit files (nine failures, each a listed edit); four browser specs (41 passed, 2 skipped); old against new with no unplanned difference, and four planted faults that stopped it; the security changes; the file counts; each defect above on the old code, except D8's cause.

**Only read.** Everything on a Mac: `osascript`, Terminal and its 120 seconds. The -1712 answer was fed in by a stand-in. So were the `lahe monitor` gap and SV6's part. No full suite was run, nor Firefox or WebKit.

## 14. Settled by the orchestrator

This section wins over earlier ones.

1. **Question 1 (D9): yes.** Fix the sweep here, with its new case in `library_session_autoclose.test.js`.
2. **S1 and S2 (D6, D7): build them.** Both only refuse or quote more.
3. **S3, S4 and S5 (D3, D2, D8): build them, last.** They let a click count as a yes for longer, so the owner answers before they merge. Build the whole slice without them first, green, with today's behavior and today's tests for those cases. Then add D2, D3 and D8, in this order, as the last three code commits. Each commit holds its code, its test edits, its new cases and its doc sentences, and passes its own tests, so `git revert` of any one of them leaves a green branch. Run the full gate twice: once just before D2, and once at the end. In the record, name the three commits.
4. **Question 3:** ten minutes. **Question 4:** no. **Question 6:** leave it.
5. **Question 5** and the two rows of section 11 go on the board. The orchestrator adds them.
6. **SV3b is on this branch already,** so all steps can be built. Its files are under review and may still change: do not edit them.
