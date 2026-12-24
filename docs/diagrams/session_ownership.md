---
read-when: Changing what an agent session owns or how a session is handed to a new agent.
---

# Session ownership and handoff

One helper runs per machine, but many agent sessions can use it at once. This
is what each session owns, the rule that keeps sessions from stepping on each
other, and what happens when a human explicitly hands a session to a new
agent.

```mermaid
flowchart TD
    Machine["One machine"] --> Helper["One shared helper<br/>(local Node process)"]

    Helper --> SessA["Agent session A<br/>(s_...)"]
    Helper --> SessB["Agent session B<br/>(s_...)"]

    SessA --> RevA1["Review 1"]
    SessA --> RevA2["Review 2"]
    RevA1 --> PageA1["Page(s) of review 1"]
    RevA2 --> PageA2["Page(s) of review 2"]
    Helper --> Pages["Every page, at its stable address<br/>name.lahe.localhost:1483,<br/>owned by no session"]

    SessB --> RevB1["Review 3"]
    

    Refuse["The CLI refuses to attach a page<br/>or a review to a session<br/>that does not already own it"]
    RevA1 -.->|"immutable owner rule"| Refuse
    RevB1 -.->|"immutable owner rule"| Refuse

    OtherAgent["Another agent runs<br/>lahe review on a file of review 1"] --> Opened["review 1 opens at its address;<br/>nothing is made or moved"]
    Opened --> Listening{"is session A's agent listening?"}
    Listening -->|"yes"| AskHuman["it says: ask your human"]
    Listening -->|"no"| Named["it names lahe session takeover A,<br/>run only when the human asks"]

    Human["Human explicitly asks for a handoff"] --> Takeover["lahe session takeover A"]
    Takeover -.->|"A's agent is listening, no --request"| RefusedCLI["refused from the CLI:<br/>the human confirms it from the Library"]
    Takeover --> Fence["session A's handoff_rev advances by 1"]
    Fence --> Reopen["the session reopens<br/>if it was closed"]
    Fence --> OldMonitor["any older lahe monitor process<br/>for session A"]
    OldMonitor --> Exit6["sees the newer handoff_rev,<br/>exits with code 6, does not relaunch"]
    Fence --> Catchup["lahe status --session A --json<br/>lists every unanswered item first"]
    Catchup --> NewAgent["new agent arms its wake channel<br/>and drains from there"]
```

## What to notice

- Ownership nests: a session owns reviews, and a review owns the pages its
  items were made on. No session owns a page's address: the helper serves
  every page at its stable address, named for its folder. Closing session A
  closes only session A, and its pages stay at their addresses for as long as
  the helper runs.
- The immutable-owner rule is not about people, it is about the session
  record. A review remembers the session that created it, and no later
  command can move it to a different session by accident. The one exception
  is a review from before sessions, which has no owner: a Library pick-up
  adopts it into the agent's session (a `review.adopted` event), and only
  while that pick-up is pending.
- One review per file. `lahe review` of a file that already has a review opens
  that review, whichever session owns it, and never makes a second one. In
  another session's review it moves nothing: it prints the address and whose
  review it is. When that session's agent is listening, it says to ask the
  human; otherwise it names the takeover, which the agent runs only when the
  human asks. `lahe review retire` ends a review on purpose, and only its own
  session may retire it. Once git says a worktree is gone, the main checkout's
  copy at the same path counts as the same file, so its review follows it
  (`docs/ongoing/STABLE_ADDRESSES.md`).
- A takeover from the command line is refused while the session's agent is
  listening (a live monitor, a lahe command in the last few minutes, or work its
  monitor handed it in the last ten). That
  handoff cuts someone off, so the human confirms it from the Library page,
  which names the agent that is listening. The confirmed request then lets the
  takeover through: Pick this up and Launch a new agent both end with
  `lahe session takeover <session> --request <id>`, and the pending request
  for that session is the human's say-so.
- Takeover does not delete anything and does not require the old agent to
  cooperate. It advances a fence number that every running monitor checks on
  its own next look, which is what makes an old monitor for the same session
  stop itself with exit code 6 instead of continuing to act on stale
  context.
- Two credentials exist, and neither can do the other's job. Each review has
  its own token, which only a page of that review holds. The Library page has
  one Library token, minted in memory at each helper start, which can list,
  open, star, rename, and queue a request, but cannot post to any review.

## Hand-over from the Library

The Library page never takes a session over itself. Pick this up and Launch a
new agent queue a request for the agent attached to the Library, and that
agent does the takeover (or starts a new agent that does).

An agent attaches one of two ways. With no LAHE session, it runs plain
`lahe library`, which starts a new session (no reviews) and attaches it.
With one, it passes `--session`. Plain `lahe library` never reuses the
attached session, because the command cannot tell one agent from another.

```mermaid
flowchart TD
    Bare["agent with no session runs<br/>lahe library"] --> Mint["a new agent session,<br/>no reviews"]
    Mint --> AttachFile[("catalog-attach.json<br/>the last agent attached")]
    Attach["agent with a session runs<br/>lahe library --session its-own-id"] --> AttachFile
    Click["reviewer clicks Pick this up<br/>or Launch a new agent"] --> Watched{"is another agent listening<br/>or working on that session?"}
    Watched -->|"yes"| Confirm["the page asks first, naming that agent<br/>and the other reviews that move"]
    Watched -->|"no"| Queue
    Confirm -->|"confirmed"| Queue[("catalog-requests.jsonl<br/>request: ids only")]
    AttachFile -.->|"names who the request is for"| Queue
    Queue -->|"catalog_requests in the drain,<br/>wakes the monitor once"| Agent["attached agent"]
    Agent -->|"pickup, static row"| Take["lahe session takeover doc-session --request id"]
    Agent -->|"pickup, pre-session or worktree row"| Serve["lahe library serve request:<br/>adopts a pre-session review into its own session,<br/>or serves the main-repo copy of a worktree"]
    Serve --> Answer
    Take --> Both["lahe monitor --session own<br/>--session doc-session"]
    Click -->|"Launch on a Mac: the helper itself,<br/>no agent needed"| Name["session named after the document;<br/>osascript opens the Terminal window"]
    Agent -->|"launch, elsewhere"| Name
    Name --> NewAgent["new agent in a new Terminal window,<br/>given the hand-off message"]
    NewAgent --> Take2["it runs lahe session takeover doc-session --request id"]
    Both --> Answer["lahe library answer request<br/>done or refused"]
    NewAgent --> Answer
    Answer --> Row["the Library row shows the answer"]
    Queue -.->|"agent stops listening, another agent attaches,<br/>or 30 minutes pass"| Expired["request expires;<br/>the row says nobody answered"]
```

- A request holds ids only. The page cannot put words into it. The drain adds
  the document's name, path and hand-off message, marked as data.
- One monitor can watch several sessions. After a pick-up the agent owns its
  own session and the document's, and watches both. The first `--session` is
  the primary, which is the name the Library shows as watching.
- A takeover moves `handoff_rev`, so the request is delivered again to the
  agent that owns the session now.
- On a Mac, Launch a new agent never waits for an agent: the helper opens the
  Terminal window itself (`src/server/library/launch.ts`), answers the
  request at once, and the new agent's takeover names that request. See
  `docs/ongoing/LIBRARY.md`.

## When the helper stops

The Library has to outlive every agent session, so the last close no longer
always stops the helper. Open reopens no session, so there is nothing for the
Library to close again; it only closes the sessions bare `lahe library` made.

```mermaid
flowchart TD
    Close["lahe session close id"] --> Last{"was that the last<br/>open session?"}
    Last -->|"no"| Up["helper keeps running"]
    Last -->|"yes"| Polled{"did the Library page poll<br/>in the last 2 minutes?<br/>(health: catalog_seen_at)"}
    Polled -->|"yes"| Up
    Polled -->|"no"| Held{"is a review page<br/>window still open?"}
    Held -->|"yes"| Up
    Held -->|"no"| Stop["helper stops"]
    Up -.->|"last close only"| Ask["writes stop-when-quiet.json"]
    Ask --> SelfCheck{"helper, every 15 seconds:<br/>no open session, no open window,<br/>no Library poll for 2 minutes?"}
    SelfCheck -->|"a session opened"| Cancel["the ask is removed;<br/>the next last close decides"]
    SelfCheck -->|"yes"| Stop

    Timer["helper timer, every 15 seconds:<br/>sweepLibrarySessions"] --> Each["each open session bare<br/>lahe library started"]
    Each --> Owns{"owns a review, taken over,<br/>or its monitor live?"}
    Owns -->|"yes"| Leave["leave it open"]
    Owns -->|"no"| Quiet{"30 minutes with no<br/>lahe command from its agent?"}
    Quiet -->|"no"| Leave
    Quiet -->|"yes"| CloseQuiet["mark it closed, and when it was<br/>the last open one, ask to stop once quiet"]
```

- A last close that leaves the helper up asks it to stop once quiet
  (`stop-when-quiet.json`). The helper stops itself after two minutes with no
  open session, no open review window and no Library poll
  (`src/server/system/self-stop.ts`). An open session never lets it stop.
- A new helper clears any old `stop-when-quiet.json`. After a sleep, the two
  minutes start again from the wake.
- A helper whose state directory is removed stops within 30
  seconds (two checks in a row), even with a session open. A restored or synced
  copy that still names that process keeps it running.
- The sweep closes a session that bare `lahe library` started, once it
  owns no reviews and its agent has been quiet for 30 minutes. A session
  reopened with `lahe session reopen` was not started that way, so the sweep
  never closes it. When it closes the last open session it writes
  `stop-when-quiet.json`, unless the helper always runs.
- Open from the Library names the document's site and opens its address. It
  does not reopen a closed session or start anything, so a review of a closed
  session opens as it is.
