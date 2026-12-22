---
read-when: Changing a file in src/server/rendering/, or when a page shows fenced divs as plain text or is drawn late.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder.
---

# `src/server/rendering/`: what a page is drawn with

This folder holds the pandoc renderer and its filter, and the fallback tab icon. Markdown rendering itself arrives with a later slice of the migration.

Source files carry no comments except their `read-when` header. The why, the traps and the history live here.

## `pandoc.ts`, `pandoc-install.ts` and `pandoc-process.ts`: rendering Markdown with pandoc

The feature-forge and research-report builds turn Markdown into HTML with pandoc, and their docs use pandoc syntax: fenced divs (`::: callout-req`), nested fences, the `{.class}` attribute form. marked cannot read those, so a doc that rendered as panels in a build showed its fences as text in Lahe. Rendering with the same tool means the two never disagree about syntax.

**A system dependency, not an npm one.** Pandoc is allowed only in this shape: nothing is installed for the user, and a machine without pandoc still renders every page with the vendored marked. The renderer answers one question per text, "did pandoc produce HTML?", and the Markdown page falls back when the answer is no.

**Two ways to wait.** A command runs pandoc and waits for it. The helper is one process every open page and every agent shares, so it never waits: it names the page the render is for (`background`), and a render that is not ready throws `PandocPendingError`, whose `ready` settles when it is worth asking again. It is thrown, not returned, because the code between a request and pandoc is synchronous and several files deep, and only the few callers at the top can wait or do without. They are the page server (serves the last good render, or answers later), the re-render on a changed source, the handled check (holds the reply) and the reply poll (says nothing yet). A new caller in the helper has to decide which of those it is.

**Slow is not failed.** Pandoc takes many seconds on a loaded machine. Running out of time, being killed by the system, or finding no room to start says nothing about the text or the installed pandoc, so none of them is an answer: the caller is told "not yet, and it stalled" and never handed a marked page. A real failure (a non-zero exit, a document too large) is an answer and is kept. The order in which an ending is judged matters, because Node ends a process with SIGKILL for its time limit and for too much output alike, and a write to a dead process reports `EPIPE` before anyone looks at why it died.

**The limits, and what each is for:**

- Two minutes beside the helper. Only to stop a runaway: a long report renders in well under a second on a quiet machine.
- Fifteen seconds when a command waits. A command asks up to three things in a row, and an agent often gives a whole command a minute, so it says pandoc is slow while somebody is still there to hear it. The person or agent runs the command again.
- Two processes at once beside the helper, so a burst of changed documents does not add to the load that made it slow.
- One render per text and one waiting per page, so a page saved over and over costs one more render, not one per save.
- A minute's rest for a text after a slow try, so a document pandoc never finishes does not keep a processor busy while its page is open.
- Three slow tries, then the plain page, so the document can be read at all, and pandoc again after half an hour in case the machine was at fault. A start that found no room is not a try.
- Killed with the helper. Once the helper is gone nothing else would ever stop a runaway.

**The extensions.** gfm plus fenced divs, as the builds read it, minus what would change the words on the page from what marked shows: heading ids (pandoc's would not match marked's, so the renderer writes the same GitHub-style ids on both engines' headings), YAML metadata (a later `---` block would vanish; the real frontmatter is already stripped), and dollar math (`$HOME` and `$PATH` would turn italic). Emoji, alerts and footnotes stay, as in the builds. Naming an extension a pandoc does not know is a hard error, so the names are checked with `--list-extensions` when pandoc is first found.

**Finding it.** The helper inherits `PATH` from whichever agent shell started it, which may not include Homebrew's folder, so `/opt/homebrew/bin` and `/usr/local/bin` are searched too. Only absolute `PATH` entries count: an empty or relative one would resolve against the helper's working folder. A found pandoc is kept for the process; a missing one is looked for again after a minute, so installing it needs no restart.

**The call.** An argument array, no shell, the Markdown on stdin, `--sandbox`, an input cap and an output cap. Node's default 1 MB output buffer is too small for a long report, hence 32 MiB. `EPIPE` only says pandoc stopped reading; when it also exited with a failure, its status and stderr are the reason. A clean exit that left input unread rendered part of the page, so it is a failure. That holds only when there was input: a version question sends none, and a pandoc that answers and exits before the helper closes its empty input reports the same `EPIPE`. Counting that as a failure judges a working pandoc unusable for a minute and draws pages plain.

**Lua is the gap in the sandbox.** `--sandbox` limits what pandoc's readers and writers open, not Lua. A data directory's `init.lua` runs on every call, so pandoc is pointed at a data directory that does not exist (a test keeps it that way), and the filter uses no `io`, `os`, `pandoc.pipe` or mediabag call (a test greps for them). `LUA_PATH`, `LUA_CPATH` and `XDG_DATA_HOME` would change what the filter's `require` and the data directory load, so the child gets a minimal environment.

**The nonce.** The filter stamps every link it wrote with a random value. Raw HTML can carry a `data-lahe-link` attribute too, so the renderer trusts only this value, which no document can know in advance. It is fixed for the process so the kept output stays valid. Only pandoc's raw output is kept; link classification depends on the render's folder and registry, so it runs on every render.

**Switches.** `LAHE_MARKDOWN_ENGINE=marked` forces the fallback; the unit suite sets it so its expected strings do not depend on the machine, and a user can set it to get the old renderer. `LAHE_PANDOC` names the binary when it is not on `PATH`, or is `none` to act as a machine without pandoc, which is how tests reach that path on a machine that has it. A caller that asks for pandoc by name (`engine: "pandoc"`) gets it even when the environment forces marked.

The notes are for the helper log. The reader sees the rail's own fixed line instead, never this text.

## `lahe_render.lua`: the pandoc filter

Moved unchanged; its own header comment explains each step. It is not `.ts`, so the comment rule does not apply, and lint compiles it (never runs it) with `luac` or pandoc's own Lua.

## `tab-icon.ts`: the fallback tab icon

A reviewer usually has several documents open, and a page with no icon gets the browser's blank default: a row of identical grey tabs. The rendered-Markdown page has always carried this icon; the gap was every other document, such as an HTML file an agent just wrote, which has a title and no icon.

**A page that declares its own icon keeps it.** This is a floor, never an override: a served page is the author's document with a review layer on it. Any icon relation counts, not just `rel="icon"`: a page that ships only `apple-touch-icon` or `mask-icon` made a choice, and a second link under it would win on some browsers and not others. The test is per `rel` token, so `rel="stylesheet"` on `icons.css` is not an icon.

The icon goes in the least presumptuous spot that works: inside `<head>`, else after `<html>`, else after the doctype. Never above the doctype: a `<link>` before `<!doctype html>` puts the browser in quirks mode, breaking the page's layout to decorate its tab.

It is an inline `data:` URI because Lahe has no runtime dependencies: no second asset to serve and no extra request. The drawing is a white page with a folded corner and an uppercase L on a blue rounded square. The Library's icon is the same family on a dark square, with books on a shelf and one leaning in blue, so it is told apart from every document tab; one constant serves its tab and its heading's brandmark, so they never drift. (`docs/CONTRACTS.md` still describes the document icon as a speech bubble; the drawing changed to a document.)
