---
read-when: Changing a file in src/server/rendering/, or when a page shows fenced divs as plain text or is drawn late.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder.
---

# `src/server/rendering/`: what a page is drawn with

This folder holds the Markdown page, the pandoc renderer and its filter, the fallback tab icon, the link rules of a rendered page and the installed document styles.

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

## `markdown-links.ts`: links in a rendered page

The file on disk keeps the links its author wrote. They are translated when the page is drawn, and nothing on disk is rewritten to make a browser happy. A link that may not be served is not a 404: it is shown as text that says where the file is.

The schemes are an allow list, read the way a browser reads them, because a script address has many spellings a browser forgives. The limit is on files, not folders: a mount serves only the files pages link to, and a generated page with thousands of links would add thousands. The most any real page has named is 171.

One registry lives for one render. It asks the disk about a path once and resolves the home folder once, so a page that links one file fifty times does the work once.

## `style-check.ts`: why it is a tokenizer

**The stylesheet rule is the security boundary.** A style is someone else's CSS on a page whose script line carries the review's token. CSS can read attributes through selectors and report them through anything it fetches. So a sheet may reach its own fonts and pictures written into it, and nothing else.

It reads the sheet once, in the order a browser does, because each place where a search and a browser disagree is a way past the search. The bytes are checked first, because a browser reads a file with a UTF-16 mark as UTF-16 whatever anyone says, and then the text that was checked is not the text that runs. A picture written as SVG loads as a document of its own, so any word in it that can name another file is refused. A `data:` address is percent-decoded on bytes, in one pass, because the server does it while pages wait.

## `style-files.ts`, `style-install.ts` and `styles.ts`: the store

Every file is opened once, without following a link, and the bytes that were checked are the bytes written or served. The check runs again when a file is served, so a folder copied in by hand cannot skip it. The kept answer is keyed on the change time too: a rewrite can keep the size and put the modified time back, but not that.

One add at a time per style. The lock names the process that holds it, so a slow add keeps it and a dead one's is taken at once. Past ten minutes it is taken whatever the pid says, because the system may have given the pid to another program. A lock with no pid was written by an older Lahe and goes stale after a minute.

A reader of the style rules: `docs/ongoing/STYLES.md` says what a style is and what the command does.

## `markdown.ts`: a Markdown file as a page

Agents never write this conversion themselves, so a list's edges do not depend on which agent opened the review. pandoc draws when it is installed and marked otherwise, and a build and Lahe agree on the syntax.

The page's shape is the one the house style is drawn for: a hero, then a numbered section for each `##`. The split reads marked's tokens, not its HTML, so a `##` in a code block opens nothing. Text before the title goes in the hero; the alternative is text that vanishes.

marked's parser reads the reference links off the list it is given, and a section is a new list, so the table is handed on.

A fenced div drawn by marked shows as text, so the page carries a tag and the rail says what to install. The page never supplies the words.

Whether a page has a diagram is answered by the body that was drawn (`mermaid`), not by searching the page for the script's name.

## `markdown-source.ts`

A notes page is opened once and checked on the open file, so a swap between the check and the read cannot point it somewhere else.

## `heading-ids.ts`

GitHub's rule, so `[text](#some-heading)` works in both places. The ids are given in document order before anything is drawn, because the hero is drawn out of order. The one departure is the `section-` prefix: a heading called "Lahe surface root" took the rail's own id and the rail did not load. pandoc's own ids are off, so its cannot drift from these.

## `link-html.ts` and `pandoc-body.ts`

One link is written by one function for both engines. pandoc's filter marks each link it wrote with this process's random value and closes it with a comment, so the end is exact even when the link's text holds HTML, and an anchor the author wrote is never touched.

## `doc-style.ts`

A drawn page holds the whole stylesheet, so a saved copy stands alone. A page an agent wrote links it by name. The `@import` line of `document.css` is dropped when read, because an import after another rule does nothing; the vendored file is not edited. The diagram colours are values, not variables: the script reads them before any stylesheet exists. Change one when `system-tokens.css` does.

## `artifact.ts` and `place-beside.ts`

The page is self-contained but for its fonts, and the diagram script when it has a diagram. They sit beside it, so it can be opened from disk or moved.

Every draw used to write them all again. Now a file is left alone when it is known to be the same: this process put it there or compared it, and the system's record of the file (its change time included, which nobody but the system sets) has not moved. After a restart the bytes are compared once. A name and a size are not enough: a write cut short, or a file changed by hand, would stay for good. A link planted where a file goes, the fonts folder included, is refused, so nothing outside the state folder is written over.

## `../sites/page-render.ts`: a page while it is being drawn

pandoc runs beside the server and can take many seconds on a busy computer. The page served, the reload check and the check of an answer read one drawing, so an agent is judged against the words the reviewer saw.

**Finished work is shown.** A drawing holds the text it was made from. Dropping it because the file was saved again meant that a page under steady work stood still, and pandoc ran for nothing. While one drawing is in the making, more saves cost one more drawing, not one each.

**Plain because slow is for now.** The text is tried again after half an hour, with the plain page up meanwhile. The page's time moves one millisecond when the better drawing replaces the plain one, so an open page reloads onto it though the file did not change. A plain drawing that replaces a plain one keeps the time: there is nothing new to reload onto. A server started again has forgotten the plain page, so a tab left open reloads once more.

A page plain because pandoc is missing or failed is never offered in place of a drawing that is being made.

The addresses a page names are read out of it once. Which of them are files is asked on every page load, because one may appear later.
