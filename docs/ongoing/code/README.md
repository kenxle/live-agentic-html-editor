---
read-when: Adding or converting a .ts file, adding a folder to the TypeScript build, or when tsc or ESLint fails in npm run lint.
not-for: Why one source folder's code works the way it does; see that folder's doc beside this one, such as server-sites.md.
---

# The TypeScript build and its rules

The source is strict TypeScript. The tests and the scripts are moving to it in slices; the [plan](../../features/20261112.01_typescript_migration/02_plan_typescript_migration.md) lists them. This page says how the build is set up, and what to do when you add to it. Which folder a file belongs in is in [the module map](../../diagrams/module_map.md).

This folder also holds one doc per source folder (`server-sites.md` for `src/server/sites/`, and so on). Source files carry no comments except their `read-when` header, so the why, the traps and the history live in those docs.

## What runs

`npm run lint` runs three things, and `gate:unit` runs `lint` first:

1. `node scripts/lint.js`: everything the compiler and ESLint do not see. [TESTING.md](../TESTING.md) lists its checks.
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
| `test/support` | es2024, dom | none | contract, domain, review-layer |
| `test/unit` (without `browser/`) | es2024 | node | every `src` project, support |
| `test/unit/browser` | es2024, dom | node | contract, domain, review-layer, library-page, support, `test/unit` |
| `scripts` | es2024 | node | nothing (its `.mts` files and `eslint-rules/`) |

Every project's `tsconfig.json` extends `tsconfig.base.json` and sets only `lib`, `types` and `outDir`. The root `tsconfig.json` lists every project. `test/unit/strictness_gate.test.js` holds this table too, with every flag of the base, and fails when what tsc resolves for any project differs from it, so a flag turned off for one folder, a `lib` or `types` added, or a reference added fails the gate. A deliberate change edits that test's table in the same commit.

**Every project keeps `"files": []` beside its `include`. Never remove it.** A project whose `include` matches nothing is an error (TS18003), and a folder can be set up before its first `.ts` file. An explicit `files` list stops that check, and `include` still picks up every `.ts` file the folder gains.

**Projects write declarations, not nothing.** The architecture asked for `noEmit`, but tsc refuses it for a project another project references (TS6310). Each project writes `.d.ts` files and its build info into `.tsbuild/<folder>/`, which git ignores. `noEmitOnError` keeps a failing build from writing a stray `.d.ts` beside the source. The build info also makes a second `tsc -b` with nothing changed much faster.

### Adding a folder

1. Add its `tsconfig.json`: extend the base, set `lib`, `types` and `outDir` (`.tsbuild/` plus the folder's path), keep `"files": []` and `"include": ["**/*.ts"]`, and list the projects it may import as `references`.
2. Add it to the root `tsconfig.json`.
3. Add a `no-restricted-imports` block for it in `eslint.config.mjs`, so a forbidden import also gets a readable message.
4. If it stands under a folder that is CommonJS (next section), give it a `package.json` holding `{"type": "module"}`.

## ES modules, and the folders that are not

The root `package.json` says `"type": "module"`. Four folders hold CommonJS and say so in a `package.json` of their own:

- **`bin/`, for good.** An old Node has to read `bin/lahe.js` far enough to say what to install. As an ES module it would show that Node's own stack trace. The path is in people's login items, wrappers and Stop hooks, so the file cannot become `.cjs` either.
- **`skills/verify-lahe/bin/`.** `lahe-verify` has no extension, so only that file says how Node reads it.
- **`test/` and `scripts/`,** until their files are TypeScript. A folder of `.ts` files under them says `"module"` again: tsc refuses `import` in a `.ts` file that Node would run as CommonJS (TS1295).

`test/unit/module_kinds.test.js` holds this.

CommonJS code can `require` a module on Node 24 with no warning, as long as the module has no top-level `await` (lint bans it). What it gets is read-only. Writing to an export throws in strict code and **does nothing at all in the rest**, so a test never replaces a function of a module: hand the function in.

**A module exports functions and constants only, never a `let` it reassigns later.** A reader that kept the value would not see the change. Lint refuses `export let` and `export var`; it cannot see a `let` exported by name later (`let x; export { x }`), so do not write that either.

Playwright translates TypeScript its own way, into CommonJS, which has no `import.meta`. So `playwright.config.js` names `src/` under `build.external`, and a browser spec runs the source as Node does. `test/unit/browser_specs_load.test.js` loads every spec, so a module Playwright cannot take fails the unit gate.

## The two browser files

`scripts/build-layer.js` builds `dist/lahe-layer.js` and `dist/lahe-library.js`, each from one entry: `src/browser/review-layer/main.ts` and `src/browser/library-page/main.ts`. An entry imports everything else, and a module's imports are its order. A new browser file needs only somebody who imports it.

**`window.LAHE` is not a namespace of modules.** It holds two names of Lahe's, `version` and `layer`; a page's own names on it stay. What a running copy lets others read is `window.__lahe.handle` (`Handle` in `boot/public-handle.ts`).

Browser specs take the layer from `test/browser/support/bundles.js`, which runs the same build in memory, so they test the source in front of them. A spec that needs an inner function gets `toolsBundle`, the same entry with names added for tests; [test-support.md](test-support.md) says which bundle is for what. `npm run build:layer` writes both files and `npm run check:layer` checks both. Who commits them is in [CLAUDE.md](../../../CLAUDE.md).

A `.ts` file may import only `.ts` files (`lahe/no-js-imports`).

## The lint rules

`eslint.config.mjs` holds them all. Starting from typescript-eslint's `strict-type-checked` set, it adds:

- no `any`, written or leaked in from `JSON.parse` or a library (`no-explicit-any`, the `no-unsafe-*` rules). Parse `unknown` into a type at the boundary instead;
- no `@ts-` comment directives, no `as` casts (`as const` is fine), no `x!`;
- a `switch` on a union handles every member, and a `default` does not count as handling one;
- names: types in PascalCase, values in camelCase, constants in camelCase or UPPER_CASE. Object keys may also be snake_case or PascalCase, because the wire format and outside APIs set them;
- no default exports (`export default` or `export { x as default }`), no exported `let` or `var` (see "ES modules, and the folders that are not"), no top-level `await`, no `enum`, no `namespace`, no `require`;
- per folder, no import of a package (Lahe has no runtime dependencies), of `node:` modules outside the server and CLI, or of a folder the table above forbids;
- `lahe/no-comments` and `lahe/no-js-imports`, the two local rules in `scripts/eslint-rules/`;
- `max-lines`: 400 for a file under `src/`. Split a longer one by what belongs together, not by length. Tests have no limit.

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

A `.ts` unit test lives under `test/unit/`, in a folder that mirrors its source (`test/unit/server/sites/script-line.test.ts`), and follows every rule above. A test of browser code goes under `test/unit/browser/`, a project of its own with DOM types, so it can import a module whose signatures name `Element` or `Range`. There is no page behind those types: the test builds the fake it needs. The `test/unit` project excludes that folder, because it has no DOM. A test of the rail's `card-list.ts` is `test/unit/browser/review-layer/rail/card-list.test.ts`. A `.ts` test cannot import a `.js` file either. For a realistic record import `test/support/data/record-fixtures.ts`; build anything else it needs (a tag) as literal text in the test. `node:test`'s own calls (`test`, `describe`, `before` and the rest) return promises the runner handles, so `no-floating-promises` allows them in test files; any other floating promise is still refused.

### Proving a rule

`test/unit/strictness_gate.test.js` does two things:

- It pins the configuration. What tsc resolves for every project, and what ESLint resolves for one file in each lint area (each `src/` folder, `test/`, `scripts/`), must equal tables in the test: the compiler options, `lib`, `types`, `include` and references, and every rule's severity and options on top of typescript-eslint's `strict-type-checked` set. Any edit to a `tsconfig*.json` or `eslint.config.mjs` fails it until the table is edited to match, in the same commit, where a reviewer sees it.
- It proves each rule bites. Every rule has a fixture under `test/fixtures/strictness/` that breaks it, and the real configuration has to refuse it. That also covers the local rules' own code, which no table can.

When you add a rule, add it to the table, add a fixture that breaks it, and add the fixture's row.
