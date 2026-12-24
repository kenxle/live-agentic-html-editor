---
read-when: Deciding where a new source file belongs, or which folders a file may import from.
---

# Module map

**In progress.** This is the layout the [TypeScript migration](../features/20261112.01_typescript_migration/02_plan_typescript_migration.md) is moving `src/` to. The browser's side is done: both browser files are built from TypeScript only. What is still JavaScript in `src/shared/`, `src/layer/` and `src/service/` are short forwarders, and `src/cli/` moves one slice at a time. [The target layout](../features/20261112.01_typescript_migration/parts/target_layout.md) says where each file goes and which slice moves it; `node scripts/import-layers.mts` prints what has moved and what may move next.

Put a new file in the folder below that matches its job. Each folder is its own TypeScript project, and the compiler refuses an import the arrows do not allow (error TS6307). See [docs/ongoing/code/README.md](../ongoing/code/README.md) for how the projects are set up.

```mermaid
flowchart TD
    subgraph ANYWHERE["runs anywhere: no DOM, no Node"]
        CONTRACT["contract<br/>the wire contract: record and message types,<br/>constant tables, and the parsers that turn<br/>untrusted data into those types"]
        DOMAIN["domain<br/>logic the server and the browser both run<br/>and must agree on"]
    end

    subgraph NODE["runs in Node"]
        SERVER["server<br/>the local HTTP server, the review store,<br/>agent sessions, sites and rendering,<br/>the Library's server side, the menu bar summary<br/>(was src/service)"]
        CLI["cli<br/>the lahe commands"]
    end

    subgraph BROWSER["runs in the browser"]
        LAYER["browser/review-layer<br/>the review layer injected into a page,<br/>bundled into dist/lahe-layer.js<br/>(was src/layer)"]
        LIBRARY["browser/library-page<br/>the Library page's script<br/>(was src/layer/catalog)"]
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

| Folder | Runs in | May import | Built so far |
| --- | --- | --- | --- |
| `src/contract/` | anywhere | nothing in `src/` | all of it |
| `src/domain/` | anywhere | `contract` | all of it |
| `src/server/` | Node | `contract`, `domain` | all of it |
| `src/cli/` | Node | `contract`, `domain`, `server` | all of it, ES modules |
| `src/browser/review-layer/` | browser | `contract`, `domain` | all of it; it starts in `main.ts`, and `boot/boot.ts` holds the order |
| `src/browser/library-page/` | browser | `contract`, `domain` | all of it; it starts in `main.ts` |

While the move is under way, an old path that callers still use keeps a one-line forwarder to its new `.ts` file (listed in `FORWARDERS` in `src/shared/manifest.js`), and both browser files are built from their `main.ts`, whose imports bring in the rest. Nothing in `src/layer/` is in either.
