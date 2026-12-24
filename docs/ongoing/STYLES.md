---
read-when: Changing installed styles, the style route or the style line on a page.
---

# Installed styles

Read this before touching `src/server/rendering/style*.ts`, `src/cli/commands/style.ts`, `src/cli/style/`, the `.lahe-styles` route in `src/server/sites/page-answers.ts`, or the style line in `src/server/rendering/frontmatter.ts`. The feature folder (`docs/features/20260930.01_style_switcher/`) is the history of why; this page is how it works now. Where the two differ, this page and the code win.

This page covers the installed half of the style switcher: installing a style, serving it, and carrying it on a page. The rail's side is summed up in "The style button in the rail" below. Read `src/browser/review-layer/rail/` (`style-switch.ts` puts it together; `style-panel.ts` holds the words, `style-preview.ts` the switching) and `style-dropdown.ts` there (the drawing) before changing it.

## Summary

- A style is a folder of CSS, fonts and metadata that a reviewer installs once per machine with `lahe style add <folder>`.
- Installed styles live in the state folder, not in any repo or reviewed folder.
- A page uses a style through one line: a stylesheet link in HTML, or `lahe-style: <id>` in Markdown frontmatter.
- A style is third-party CSS on a page that carries a review token. So the stylesheet may reach only its own fonts and inline images, and nothing else. That one rule is the security boundary.
- The rule runs at install and again every time the helper serves the file.

## What a style folder is

The folder's name is the style's id. The folder holds:

- `style.css`, at most 1 MB
- `metadata.json`, at most 64 KB
- `fonts/*.woff2`, optional, at most 16 files of at most 2 MB each
- `DESIGN.md` and licence files, optional, copied for the reader and never served

The id pattern, the hex colour rule and the name limits are spelled once, in `src/contract/style-rules.ts`, which loads in Node and in the layer bundle, so the service and the rail check the same rules.

The id is the folder's name, lowercased, with spaces and underscores turned into hyphens. It is lowercase letters, digits and hyphens, starts with a letter or digit, and is at most 40 characters. `international` is the house style's id and cannot be installed.

`metadata.json` has these keys:

- `name`, required: letters, digits, spaces, hyphens, apostrophes and ampersands, at most 40 characters. It is written into a note to the agent, so it stays plain.
- `description`, optional, at most 300 characters.
- `version`, optional, at most 20 characters of letters, digits, dots, plus and hyphen.
- `palette`, optional, a list of `{value}` hex colours. The first six are used. A value that is not hex refuses the folder.

No string in the metadata may hold a control character or a bidirectional override. Other keys stay on disk and are never read.

Real style folders also carry `html/`, `screenshots/`, `scripts/` and `directions/`. Install skips anything that is not on the list above instead of refusing it.

## How `lahe style add` installs

The command parses and prints. Every rule is in the four `style*.ts` modules in `src/server/rendering/`.

- It takes one or more folders. A refused folder does not stop the others. The exit code is `1` if any folder was refused.
- It reads each file once. A file must not be a symlink, is opened without following one, and is checked as a regular file on that same handle. The bytes that were checked are the bytes written.
- It checks the metadata, the font names and sizes, and the stylesheet rule below.
- It copies the files into `<state dir>/styles/<id>/`. The state folder is owner-only.
- Installing the same id again replaces it. A per-id lock and a rename-aside keep the old install in place if the new one fails.
- The lock holds the adding process's id and a random value. While that process runs, the lock is its own for up to ten minutes; a dead one's is taken at once, and a lock with no id (from an older Lahe) after a minute. A lock is taken over only if it still holds what was read, and an add releases the lock only while it still holds its own value. Every failure inside an install is a refusal with a reason, never a stack trace, and leaves no `.new-` or `.old-` folder behind.
- Two folder names can make the same id ("Field Guide" and "field_guide"). The second replaces the first, as a reinstall does.
- `lahe style list` prints each installed style's id, name and version. It also prints any hand-copied folder that breaks the rules, with the reason. There is no remove command: delete the folder under `<state dir>/styles/`.

Flags and exit codes are in `docs/CLI.md`.

## The stylesheet rule

The bytes are checked before the text. The sheet is refused if it starts with a UTF-16 byte-order mark (FE FF or FF FE), holds a NUL byte, is not valid UTF-8, or has an `@charset` other than `"utf-8"`. A browser decodes a UTF-16 sheet as UTF-16 whatever the server says, so without this the text the tokenizer checked would not be the text the browser runs. A UTF-8 byte-order mark is allowed. Install and serve both call the same bytes check, `checkStylesheetBytes`.

A tokenizer reads the sheet left to right the way a browser does. It follows CSS Syntax Level 3 for comments, strings and `url()`. A string ends at an unescaped newline. A backslash-newline inside a string continues it. Names match ignoring case. It is a tokenizer and not a text scan because every place a scan and a browser disagree is a way past the check.

Outside comments and strings, the sheet is refused if it has:

- any `@import`, with or without a vendor prefix
- any backslash
- any function that fetches by string: `image-set`, `image`, `cross-fade`, `src`, `element`, with or without a vendor prefix
- any `url()` that is not `./fonts/<file>.woff2` or `fonts/<file>.woff2` naming a file in the folder, and is not an allowed `data:` value

A `url()` value is read the way a browser's URL parser reads it: tab, CR and LF are dropped from the whole value, and leading and trailing spaces and control characters are trimmed.

An allowed `data:` value is `data:image/svg+xml`, `data:image/png` or `data:font/woff2`. It may carry only `charset=` parameters, plus `base64` as the last one. The payload is base64 only when the header ends in `;base64`, and it is percent-decoded before it is base64-decoded, as a browser does. A decoded SVG must be UTF-8 with no NUL and no UTF-16 byte-order mark, and it is refused if it holds `href`, `url(`, `@import`, `&`, a backslash, `src=`, `<foreignObject`, `<style`, `image-set`, `image(`, `src(`, or an XML encoding other than UTF-8. An SVG used behind `mask` or `filter` loads as a document of its own, so it may name no other file.

A backslash inside a string is allowed, so `content: "\00A7"` and a custom property string continued over lines both pass. A backslash outside a string is refused.

`attr()` is not refused. CSS does not let an `attr()` value become a URL, and no paid style uses it. If that changes, it is one name in `FETCHING_FUNCTIONS`.

## How the `.lahe-styles` path is served

The helper's pages, a folder site and a notes page alike, answer any path that has a `.lahe-styles` segment from `styles.ts`. They never answer it from the disk under the site's root. So a copy of a style in a reviewed folder, or beside an artifact, is never served.

What follows the last `.lahe-styles` segment must be exactly one of:

- `index.json`: the installed list, `{styles: [{id, name, description, palette}]}`, built from the checked metadata
- `<id>/style.css`, which passes the stylesheet rule
- `<id>/fonts/<file>.woff2`

Anything else under that segment is a 404. So is a style that breaks a rule: a sheet that fails the check, a symlink, a size cap, or a file with more than one hard link. A refused style also writes one line to `helper.log` per server, per style and reason, naming the style and the reason. An error while answering is a 404 and one line too.

The id and file name are checked by pattern before any file system call. The server keeps the checked bytes per file, keyed on size, modification time, change time, inode and device, so a changed file is checked again. The change time is in the key because a rewrite can keep the size and put the modification time back.

Only `style.css`, fonts and the list are readable. `metadata.json`, `DESIGN.md` and licences are never served.

## How a page carries a style

- HTML: `<link rel="stylesheet" href="./.lahe-styles/<id>/style.css">` on the line right after the `./.lahe-doc-style.css` link. A link written before the house style loses the cascade and the page looks wrong. The layer does not police that.
- Markdown: the frontmatter line `lahe-style: <id>`. The renderer reads the first line that is exactly `lahe-style:`, optional spaces, an id, and optional trailing spaces. No quotes, lower case only. Anything else is no style.

For Markdown, the renderer puts the same link right after the inlined house style, in the head, outside the body's relative-URL rewrite. The inlined house style carries the attribute `data-lahe-doc-style` so the layer can find it on either kind of page. A frontmatter block that holds only the style line is not shown as "Document metadata".

A style that is not installed falls back to the house style.

When Lahe writes a rendered Markdown file to disk, it copies the style's checked `style.css` and fonts beside it at `.lahe-styles/<id>/`, so the saved file opened from disk still shows the style. The helper never serves that copy. It answers the reserved segment from the installed styles, so a removed or reinstalled style shows as it is now. A missing or refused style is copied as nothing, and a failed copy never fails the render. The copy goes stale after a reinstall until the next render.

## The style button in the rail

The reviewer tries a style from a swatch button in the rail's head, left of the PDF button and the "..." menu. It is not in that menu.

- **When it shows.** Only on a page that uses the house style: a link to `./.lahe-doc-style.css`, or rendered Markdown. A page with its own CSS gets no button.
- **What it opens.** A click opens a dropdown that hangs from the head. It holds the status line, "Ask the agent to use ..." and "Back to the document's style", then the style list with each style's palette strip, then any notes (a missing style, a removed style, nothing installed). A style list that does not answer (the helper is restarting) leaves a preview on and the list as it was.
- **How it closes.** Click the button again, press Esc, press Close, or click anywhere else on the page or the rail. Opening the "..." menu or the PDF tray closes it too, and so do collapsing the rail and presenting. A pick does not close it, so the reviewer can walk the list with clicks or arrow keys. Esc, Close and the second click put focus back on the button.
- **The dot.** While a preview is on, a small accent dot sits on the button's corner, so the reviewer knows the page is not in its own style with the dropdown closed. Hovering the button says which style, or the waiting sentence after an Ask. A style removed under a preview gets a warn-coloured dot instead. Its sentence is in the dropdown, and closing the dropdown dismisses it.
- **For a screen reader.** The button's name is "Document style", it carries `aria-expanded` and `aria-controls`, and the hover line is its description. The status line is a polite live region. Focus goes to the checked style when the dropdown opens.

The words, the dot's state and the hover line come from `panelView` in `src/browser/review-layer/rail/style-panel.ts`. The button and the dropdown are drawn in `src/browser/review-layer/rail/style-dropdown.ts`. A spec reads them through `window.__lahe.stylePanel()`.

## What is refused and why

- A stylesheet with any reach beyond its own fonts and inline images. CSS can read attribute values with selectors and report them through any fetch: a `url()`, an `@import`, or a remote font's `unicode-range`. The page has a review token on its script line, so none of that may leave the machine.
- A symlink anywhere in the folder, or a served file with more than one hard link. This stops a style from reading a file outside its folder.
- A name or description that carries control or bidirectional characters. Metadata is printed in a terminal and the name is written into a note to the agent.
- A name outside plain characters. The note to the agent is Lahe's fixed sentence plus a checked id and the name, so a name cannot carry an instruction.
- The id `international`, which belongs to the house style.
- An id that fails the pattern, wherever it arrives from: install, a served path, Markdown frontmatter, a note, or the list. A failing id is treated as no style.

## Known limits

These are recorded, not defended against.

- A style can hide the rail or change what the page shows. The rail sits in a closed shadow root, but its host element is in the page. A style could hide the rail, or hide or add visible text so the reviewer reads something other than the source. The reviewer chose to install it and can delete its folder.
- Another website can try to load a style's stylesheet from a page's stable address to learn which styles are installed. Every page response carries `Cross-Origin-Resource-Policy: same-origin`, and the helper sends no CORS header, so it cannot read the list. The list names styles to scripts on pages the server already serves, and it is not secret.
- A page flashes in the document's style for a moment on reload during a preview, because the library loads at the end of the body.
- Mermaid diagrams keep the house palette under every style.
- A check-then-open race remains on the serve path. Each folder level is checked with `lstat` before the file is opened, and a folder swapped for a symlink in between could point the open somewhere else. The file itself is opened without following a symlink, checked as a regular file with one link, and its real path must sit inside the styles folder, which narrows it. Winning the race needs write access to the styles folder, which is inside the owner-only (0700) state folder, so anyone who can do it can already change the style's files directly. Accepted, not defended further.
- The page does not move for the rail. On a wide window, wide tables, code blocks and images can run under the open rail, under every style including the house style. Making the page narrow itself while the rail is open was proposed and declined: the page keeps its own layout whether the rail is open or closed. A style keeps its prose clear of the rail where it can; wide content is left full width.
- A page that the helper does not serve (a dev server, `file://`) cannot fetch the list. The dropdown then shows the house style alone.

## Tests

- `test/unit/server/rendering/style*.test.ts`: the id, metadata and stylesheet rules, install and its lock, and serving.
- `test/unit/style_command.test.js`: `lahe style add` and `lahe style list`.
- `test/unit/static_styles.test.js`: the served shapes and the 404s.
- `test/unit/server/rendering/markdown-style.test.ts`, `test/unit/server/sites/rebuild.test.ts`: the frontmatter line, the link, and the copy beside a written file.
- `test/browser/markdown_style_file.spec.js`: a saved Markdown file shows its style over `file://`.
- `test/unit/browser/review-layer/rail/`: the words and the button's dot (`style-panel.test.ts`), switching (`style-preview.test.ts`), the list, the stored choice and the note to the agent.
- `test/browser/style_switcher.spec.js`: the button and its dropdown on a real review, and every switcher behaviour. `LAHE_BUTTON_SCREENSHOT_DIR` writes the button's screenshots.
- `test/browser/style_switcher_keep.spec.js`: keeping a style on a Markdown page, end to end.
- `test/fixtures/styles/sample/` is a small real style for tests.
