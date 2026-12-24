---
read-when: Adding or converting a .ts file, adding a folder to the TypeScript build, or when tsc or ESLint fails in npm run lint.
not-for: Why one source folder's code works the way it does; see that folder's doc beside this one, such as server-sites.md.
---

# The TypeScript build and its rules

Lahe is moving from JavaScript to strict TypeScript in slices; the [plan](../../features/20261112.01_typescript_migration/02_plan_typescript_migration.md) lists them and the [target layout](../../features/20261112.01_typescript_migration/parts/target_layout.md) says where every file goes. This page says how the build is set up while the move is under way, and what to do when you add to it.

This folder also holds one doc per source folder (`server-sites.md` for `src/server/sites/`, and so on). Source files carry no comments except their `read-when` header, so the why, the traps and the history live in those docs.

## What runs

`npm run lint` runs three things, and `gate:unit` runs `lint` first:

1. `node scripts/lint.js`: syntax of every `.js` file, duplicate declarations, Lua, no jsdom, manifest completeness, kebab-case `.ts` names under `src/`, and no package import in a `.js` file under `src/` or in `bin/` (only a relative path or a Node built-in; ESLint's package ban covers the `.ts` files).
2. `tsc -b`: the compiler, over every project below.
3. `eslint --max-warnings 0`: the rules below, over every `.ts` and `.mts` file. A warning fails it too.

All three need the dev dependencies, so a fresh clone or worktree runs `npm install` first.

The server and the CLI run their `.ts` files directly on Node 24.12 or newer, which strips the types. Nothing is compiled for them. So only syntax Node can erase is allowed (no `enum`, no runtime `namespace`, no parameter properties), and imports name the `.ts` extension.

## The projects

Each folder is its own TypeScript project, and a project can import only the projects it lists as references. An import outside them fails with TS6307. The browser projects have the DOM and no Node types; the server and CLI have Node's types and no DOM; `contract` and `domain` have neither.

| Project | `lib` | `types` | May import |
| --- | --- | --- | --- |
| `src/contract` | es2024 | none | nothing |
| `src/domain` | es2024 | none | contract |
| `src/server` | es2024 | node | contract, domain |
| `src/cli` | es2024 | node | contract, domain, server |
| `src/browser/review-layer` | es2024, dom | none | contract, domain |
| `src/browser/library-page` | es2024, dom | none | contract, domain |
| `test/support` | es2024 | none | contract, domain, review-layer |
| `test/unit` (without `browser/`) | es2024 | node | every `src` project, support |
| `test/unit/browser` | es2024, dom | node | contract, domain, review-layer, library-page, support, `test/unit` |
| `scripts` | es2024 | node | nothing (its `.mts` files and `eslint-rules/`) |

Every project's `tsconfig.json` extends `tsconfig.base.json` and sets only `lib`, `types` and `outDir`. The root `tsconfig.json` lists every project. `test/unit/strictness_gate.test.js` holds this table too, with every flag of the base, and fails when what tsc resolves for any project differs from it, so a flag turned off for one folder, a `lib` or `types` added, or a reference added fails the gate. A deliberate change edits that test's table in the same commit.

**Every project keeps `"files": []` beside its `include`. Never remove it.** A project whose `include` matches nothing is an error (TS18003), and several folders have no `.ts` file yet. An explicit `files` list stops that check, and `include` still picks up every `.ts` file the folder gains. So a slice that adds a folder's first file changes no config: the folder is already built, and its references are already in place.

**Projects write declarations, not nothing.** The architecture asked for `noEmit`, but tsc refuses it for a project another project references (TS6310). Each project writes `.d.ts` files and its build info into `.tsbuild/<folder>/`, which git ignores. `noEmitOnError` keeps a failing build from writing a stray `.d.ts` beside the source. The build info also makes a second `tsc -b` with nothing changed much faster.

### Adding a folder

1. Add its `tsconfig.json`: extend the base, set `lib`, `types` and `outDir` (`.tsbuild/` plus the folder's path), keep `"files": []` and `"include": ["**/*.ts"]`, and list the projects it may import as `references`.
2. Add it to the root `tsconfig.json`.
3. Add a `no-restricted-imports` block for it in `eslint.config.mjs`, so a forbidden import also gets a readable message.
4. If it is a new top-level folder, give it a `package.json` holding `{"type": "module"}` (next section).

## ES modules while the root is CommonJS

The root `package.json` has no `"type"` until the finishing slice, so every `.js` file stays CommonJS. A `.ts` file with `import` syntax in such a folder is refused by tsc (TS1295, TS1287) and warned about by Node. So each folder that holds `.ts` files has a `package.json` holding only `{"type": "module"}`: `src/contract`, `src/domain`, `src/server`, `src/browser`, `test/unit/server` and `scripts/eslint-rules` and `src/cli`. The `.js` files left in `src/cli/` hand on in ES module syntax (`export * from`), which CommonJS code can still `require`.

`scripts/` itself holds CommonJS scripts, so its one TypeScript entry point is `import-layers.mts`; `.mts` is always an ES module.

CommonJS code can `require` a converted module on Node 24 with no warning, as long as the module has no top-level `await` (lint bans it).

Playwright translates TypeScript its own way, into CommonJS, which has no `import.meta`. So `playwright.config.js` names `src/` under `build.external`, and a browser spec runs the source as Node does. `test/unit/browser_specs_load.test.js` loads every spec, so a module Playwright cannot take fails the unit gate.

## Moving a file

When a `.js` file becomes a `.ts` file somewhere else, its old path keeps a one-line CommonJS forwarder, so callers that are still JavaScript keep working:

```js
module.exports = require("../server/sites/script-line.ts");
```

The forwarder is listed in `FORWARDERS` in `src/shared/manifest.js`. The `.ts` file is not in the manifest, unless the browser loads it (next section): lint's completeness check skips `.ts` files and the `package.json` and `tsconfig.json` files, because the folder owns them. Forwarders are removed in the finishing slice.

A module the browser also loads gets an ordinary object at its old path instead, a copy of its exports, because old code and tests replace functions on these objects and an ES module namespace is read-only. When several modules replace one old file, the forwarder copies all of them:

```js
module.exports = Object.assign({}, require("../domain/elapsed.ts"));
```

**A converted module exports functions and constants only, never a `let` it reassigns later.** The forwarder and the bundle both hand callers a copy of the exports, taken once when the module loads. A reassigned export would change in the module and not in the copy. Lint refuses `export let` and `export var`; it cannot see a `let` exported by name later (`let x; export { x }`), so do not write that either.

### Moving a browser file

The review layer (`dist/lahe-layer.js`) and the Library page (`dist/lahe-library.js`) are built by `scripts/build-layer.js` from two lists in the manifest, `LAYER_FILES` and `CATALOG_PAGE`, in their order. Old files in those lists still read their dependencies off `window.LAHE` as they load, so a converted module has to be put there for them. The build does it from the manifest entry; nothing else changes:

- Set the entry's `path` to the `.ts` file, at the old file's place in the list.
- Add `registers`: the `window.LAHE` names the old file registered itself under (they do not always match the file name; `export.js` is both `exporter` and `export`). Use `[]` for a module nothing reads off the namespace.
- When several modules replace one old file, add `modules`: every one of them, `path` first. The build registers one object holding all their exports, and refuses two modules that export the same name.
- The registered object is an ordinary, writable copy of the exports, the same as the forwarder's.

The Library page's list is one entry, `src/browser/library-page/main.ts`. It imports everything else, so nothing on that page reads `window.LAHE`.

Browser specs that load the layer into a page take it from `test/browser/support/bundles.js`, which runs the same build in memory, so they test the source in front of them. `npm run build:layer` writes both files and `npm run check:layer` checks both. Builders never commit `dist/`.

A `.ts` file may import only `.ts` files (`lahe/no-js-imports`). To see what you can convert now, run:

```
node scripts/import-layers.mts
```

It prints the unconverted `.js` files under `src/` in layers. Layer 0 imports nothing unconverted. Files in an import cycle print as one group, to convert together.

## The lint rules

`eslint.config.mjs` holds them all. Starting from typescript-eslint's `strict-type-checked` set, it adds:

- no `any`, written or leaked in from `JSON.parse` or a library (`no-explicit-any`, the `no-unsafe-*` rules). Parse `unknown` into a type at the boundary instead;
- no `@ts-` comment directives, no `as` casts (`as const` is fine), no `x!`;
- a `switch` on a union handles every member, and a `default` does not count as handling one;
- names: types in PascalCase, values in camelCase, constants in camelCase or UPPER_CASE. Object keys may also be snake_case or PascalCase, because the wire format and outside APIs set them;
- no default exports (`export default` or `export { x as default }`), no exported `let` or `var` (see "Moving a file"), no top-level `await`, no `enum`, no `namespace`, no `require`;
- per folder, no import of a package (Lahe has no runtime dependencies), of `node:` modules outside the server and CLI, or of a folder the table above forbids;
- `lahe/no-comments` and `lahe/no-js-imports`, the two local rules in `scripts/eslint-rules/`;
- `max-lines`, configured but off until each area's split slice turns it on.

Comments that configure ESLint itself (`eslint-disable` and the like) are switched off, so no file can turn a rule off for itself.

### The header

`lahe/no-comments` allows exactly one comment in a `.ts` file, and requires it: this block, first in the file, holding one `read-when` line and, when it applies, one `not-for` line.

```ts
/*
 * read-when: Changing how the lahe script line is found, placed, replaced or removed in an HTML file.
 */
```

The header routes an agent to the file; it never summarizes what the file does. Every other comment is refused.

### Tests in TypeScript

A `.ts` unit test lives under `test/unit/`, in a folder that mirrors its source (`test/unit/server/sites/script-line.test.ts`), and follows every rule above. A test of browser code goes under `test/unit/browser/`, a project of its own with DOM types, so it can import a module whose signatures name `Element` or `Range`. There is no page behind those types: the test builds the fake it needs. The `test/unit` project excludes that folder, because it has no DOM. `npm run test:unit` runs `test/unit/*.test.js` and `test/unit/**/*.test.ts`. A test cannot import a `.js` file either. For a realistic record import `test/support/data/record-fixtures.ts`; build anything else it needs (a tag) as literal text in the test. `node:test`'s own calls (`test`, `describe`, `before` and the rest) return promises the runner handles, so `no-floating-promises` allows them in test files; any other floating promise is still refused.

### Proving a rule

`test/unit/strictness_gate.test.js` does two things:

- It pins the configuration. What tsc resolves for every project, and what ESLint resolves for one file in each lint area (each `src/` folder, `test/`, `scripts/`), must equal tables in the test: the compiler options, `lib`, `types`, `include` and references, and every rule's severity and options on top of typescript-eslint's `strict-type-checked` set. Any edit to a `tsconfig*.json` or `eslint.config.mjs` fails it until the table is edited to match, in the same commit, where a reviewer sees it.
- It proves each rule bites. Every rule has a fixture under `test/fixtures/strictness/` that breaks it, and the real configuration has to refuse it. That also covers the local rules' own code, which no table can.

When you add a rule, add it to the table, add a fixture that breaks it, and add the fixture's row.
