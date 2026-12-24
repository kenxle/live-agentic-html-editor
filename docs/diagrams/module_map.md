---
read-when: Deciding where a new source file belongs, or which folders a file may import from.
---

# Module map

Put a new file in the folder below that matches its job. Each folder is its own TypeScript project, and the compiler refuses an import the arrows do not allow (error TS6307). A folder is a file's owner; there is no other list. See [docs/ongoing/code/README.md](../ongoing/code/README.md) for how the projects are set up.

```mermaid
flowchart TD
    subgraph ANYWHERE["runs anywhere: no DOM, no Node"]
        CONTRACT["contract<br/>the wire contract: record and message types,<br/>constant tables, and the parsers that turn<br/>untrusted data into those types"]
        DOMAIN["domain<br/>logic the server and the browser both run<br/>and must agree on"]
    end

    subgraph NODE["runs in Node"]
        SERVER["server<br/>the local HTTP server, the review store,<br/>agent sessions, sites and rendering,<br/>the Library's server side, the menu bar summary"]
        CLI["cli<br/>the lahe commands"]
    end

    subgraph BROWSER["runs in the browser"]
        LAYER["browser/review-layer<br/>the review layer injected into a page,<br/>bundled into dist/lahe-layer.js"]
        LIBRARY["browser/library-page<br/>the Library page's script"]
    end

    DOMAIN --> CONTRACT
    SERVER --> CONTRACT
    SERVER --> DOMAIN
    CLI --> CONTRACT
    CLI --> DOMAIN
    CLI --> SERVER
    LAYER --> CONTRACT
    LAYER --> DOMAIN
    LIBRARY --> CONTRACT
    LIBRARY --> DOMAIN
```

An arrow means "may import". The two browser folders may not import each other, and nothing imports `cli`.

| Folder | Runs in | May import | Holds |
| --- | --- | --- | --- |
| `src/contract/` | anywhere | nothing in `src/` | the shapes and names that leave a process: records, events, routes, tokens, failures |
| `src/domain/` | anywhere | `contract` | the rules both sides must agree on: the normalizer, item states, gestures, review.json |
| `src/server/` | Node | `contract`, `domain` | `http/`, `store/`, `sessions/`, `sites/`, `rendering/`, `library/`, `menu-bar/`, `system/`; it starts in `main.ts` |
| `src/cli/` | Node | `contract`, `domain`, `server` | `main.ts`, one file for each command in `commands/`, and a folder for the work of each |
| `src/browser/review-layer/` | browser | `contract`, `domain` | `anchoring/`, `protection/`, `storage/`, `editing/`, `review/`, `rail/`, `boot/`; it starts in `main.ts`, and `boot/boot.ts` holds the order |
| `src/browser/library-page/` | browser | `contract`, `domain` | the Library page; it starts in `main.ts` |
