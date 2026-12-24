#!/usr/bin/env node
/*
 * read-when: Changing what npm run lint checks, or when lint fails on a rule that is not plain syntax.
 */

// The lint gate. It runs every check below before
// it exits so one failure does not hide the others.
//
//   1. SYNTAX. `node --check` over every tracked .js file. The cheapest possible
//      gate against a broken commit.
//   1b. DUPLICATE DECLARATIONS. A function declared twice at a file's top level.
//      Node accepts it (the second silently wins), but Playwright's parser
//      refuses it, so it only surfaced when the browser suite loaded the file:
//      a merge of two branches that each added `validPort` to one file did that.
//   1c. LUA SYNTAX. Every .lua file under src/ (the pandoc filter) compiles,
//      with luac or pandoc's own Lua. Skipped, with a line saying so, on a
//      machine with neither.
//   2. NO JSDOM. Not in package.json, and not required or imported anywhere
//      under test/. This is one of the four rules that bind every builder in the
//      plan: jsdom has no layout, no caret rectangles, no policy enforcement and
//      no real key events, so every assertion that would catch the three
//      symptoms is impossible in it. The rule stops being a slogan here.
//   3. SOURCE KINDS. Under src/ stand .ts files, each folder's tsconfig.json and
//      the pandoc filter, and nothing else. The folder is a file's owner, and
//      the compiler's project references say what it may import. See
//      lint_source_kinds.js.
//   4. KEBAB-CASE .ts NAMES. Every .ts file under src/ is named in kebab-case,
//      the standard the migration renames everything to.
//   5. NO PACKAGE IMPORTS IN bin/. Every require(), import, export from and
//      import() in a .js file in bin/ names a relative path or a Node built-in.
//      ESLint's no-restricted-imports covers the .ts files only; this covers the
//      rest. See lint_imports.js.
//   6. NO IMPORT CYCLE among the .ts files under src/. See lint_cycles.js.
//
// tsc -b and ESLint run after this script in `npm run lint`; see
// docs/ongoing/code/README.md. The walk skips docs/ and .claude/worktrees/:
// the first holds one-off measurement scripts, the second holds whole copies of
// the repo that each worktree lints for itself.

const { execFileSync } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");

const root = path.join(__dirname, "..");
const skipDirs = new Set(["node_modules", ".git", ".tsbuild", "test-results", "playwright-report"]);
const skipPaths = new Set(["docs", ".claude/worktrees"]);

// ---------------------------------------------------------------------------
// Shared file walking
// ---------------------------------------------------------------------------

function collectFiles(dir, out, filter) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skipDirs.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (skipPaths.has(relative(full))) continue;
    if (entry.isDirectory()) {
      collectFiles(full, out, filter);
    } else if (entry.isFile() && filter(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function isJs(name) {
  return name.endsWith(".js");
}

function isTs(name) {
  return name.endsWith(".ts");
}

function relative(file) {
  return path.relative(root, file).split(path.sep).join("/");
}

const problems = [];

function fail(check, lines) {
  problems.push({ check: check, lines: lines });
}

// ---------------------------------------------------------------------------
// 1. Syntax
// ---------------------------------------------------------------------------

const jsFiles = collectFiles(root, [], isJs);
const syntaxErrors = [];

for (const file of jsFiles) {
  try {
    execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });
  } catch (err) {
    syntaxErrors.push(
      "Syntax error in " + relative(file) + ":\n" + (err.stderr ? err.stderr.toString() : String(err))
    );
  }
}

if (syntaxErrors.length > 0) fail("syntax", syntaxErrors);

// ---------------------------------------------------------------------------
// 1b. Duplicate top-level declarations
// ---------------------------------------------------------------------------
//
// The check lives in its own file so a unit test can run it on a fixture
// without running the whole gate.

const { duplicateDeclaration } = require("./lint_duplicates.js");
const duplicates = [];

for (const file of jsFiles) {
  const message = duplicateDeclaration(file);
  if (message) duplicates.push(relative(file) + ": " + message);
}

if (duplicates.length > 0) fail("duplicate-declaration", duplicates);

// ---------------------------------------------------------------------------
// 1c. Lua syntax
// ---------------------------------------------------------------------------

const { findLuaChecker, luaSyntaxError } = require("./lint_lua.js");
const luaFiles = collectFiles(path.join(root, "src"), [], function (name) {
  return name.endsWith(".lua");
});
const luaChecker = luaFiles.length ? findLuaChecker() : null;
const luaErrors = [];

if (luaChecker) {
  for (const file of luaFiles) {
    const message = luaSyntaxError(file, luaChecker);
    if (message) luaErrors.push("Syntax error in " + relative(file) + ":\n" + message);
  }
}

if (luaErrors.length > 0) fail("lua-syntax", luaErrors);

const luaSummary = !luaFiles.length
  ? "no Lua files"
  : luaChecker
    ? "lua: " + luaFiles.length + " file" + (luaFiles.length === 1 ? "" : "s") + " via " + luaChecker.name
    : "lua: " + luaFiles.length + " file" + (luaFiles.length === 1 ? "" : "s") + " NOT checked, no luac or pandoc here";

// ---------------------------------------------------------------------------
// 2. No jsdom
// ---------------------------------------------------------------------------
//
// Two halves, because a dependency and an import fail differently: a
// devDependency nobody imports is an invitation, and an import with no
// dependency is a test that only runs on the machine that has it lying around.

// This file lives in scripts/, and the import scan only reads test/, so naming
// the banned module here plainly does not trip the check on itself.
const JSDOM_NAME = "jsdom";

function jsdomInPackageJson() {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const sections = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];
  const hits = [];
  sections.forEach(function (section) {
    const block = pkg[section] || {};
    Object.keys(block).forEach(function (name) {
      if (name === JSDOM_NAME || name.indexOf(JSDOM_NAME + "-") === 0 || name.indexOf("/" + JSDOM_NAME) !== -1) {
        hits.push("package.json " + section + " declares " + name);
      }
    });
  });
  return hits;
}

// require("jsdom"), require('jsdom/lib/...'), import ... from "jsdom",
// import("jsdom"). Matched against the module specifier only, so prose in a
// comment does not trip it and a real import cannot hide behind whitespace.
const JSDOM_SPECIFIER = new RegExp(
  "(?:require\\s*\\(|import\\s*\\(|from\\s+|import\\s+)\\s*[\"']" + JSDOM_NAME + "(?:[/\"'])",
  "g"
);

function jsdomImports() {
  const hits = [];
  collectFiles(path.join(root, "test"), [], function (name) {
    return isJs(name) || isTs(name);
  }).forEach(function (file) {
    const source = fs.readFileSync(file, "utf8");
    source.split("\n").forEach(function (line, index) {
      JSDOM_SPECIFIER.lastIndex = 0;
      if (JSDOM_SPECIFIER.test(line)) {
        hits.push(relative(file) + ":" + (index + 1) + "  " + line.trim());
      }
    });
  });
  return hits;
}

const jsdomHits = jsdomInPackageJson().concat(jsdomImports());

if (jsdomHits.length > 0) {
  fail("no-jsdom", [
    "jsdom is banned in this project, in package.json and anywhere under test/.",
    "It has no layout, no caret rectangles, no CSP enforcement and no real key",
    "events, so every assertion that catches the symptoms this tool exists to fix",
    "is impossible in it. Write the test as a real browser test instead.",
    ""
  ].concat(jsdomHits.map(function (hit) {
    return "  " + hit;
  })));
}

// ---------------------------------------------------------------------------
// 3. Source kinds
// ---------------------------------------------------------------------------

const { strayFiles } = require("./lint_source_kinds.js");
const strays = strayFiles(root);

if (strays.length > 0) {
  fail("source-kinds", [
    "Under src/ stand only .ts files, a folder's tsconfig.json and the pandoc filter.",
    ""
  ].concat(strays.map(function (file) {
    return "  " + file;
  })));
}

// ---------------------------------------------------------------------------
// 4. Kebab-case .ts names
// ---------------------------------------------------------------------------

const KEBAB_TS = /^[a-z0-9]+(?:-[a-z0-9]+)*\.ts$/;
const sourceFiles = collectFiles(path.join(root, "src"), [], isTs);
const badNames = sourceFiles
  .filter(function (file) {
    return !KEBAB_TS.test(path.basename(file));
  })
  .map(relative)
  .sort();

if (badNames.length > 0) {
  fail("kebab-case", [
    "Every .ts file under src/ is named in kebab-case: lowercase words joined by hyphens, then .ts.",
    ""
  ].concat(badNames.map(function (file) {
    return "  " + file;
  })));
}

// ---------------------------------------------------------------------------
// 5. No package imports in bin/
// ---------------------------------------------------------------------------

const { packageImports, filesToCheck } = require("./lint_imports.js");
const packageHits = packageImports(filesToCheck(root), root);

if (packageHits.length > 0) {
  fail("no-package-imports", [
    "A .js file in bin/ may load only a relative path or a Node built-in.",
    "Lahe has no runtime dependencies: a clone runs with no npm install.",
    ""
  ].concat(packageHits.map(function (hit) {
    return "  " + hit;
  })));
}

// ---------------------------------------------------------------------------
// 6. No import cycle
// ---------------------------------------------------------------------------

const { importCycles } = require("./lint_cycles.js");
const cycles = importCycles(sourceFiles);

if (cycles.length > 0) {
  fail("import-cycle", [
    "A module may not import itself through others. Move what both need into a file of its own.",
    ""
  ].concat(cycles.map(function (cycle) {
    return "  " + cycle.map(relative).join(" -> ");
  })));
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

if (problems.length > 0) {
  problems.forEach(function (problem) {
    process.stderr.write("\nlint [" + problem.check + "] FAILED\n");
    problem.lines.forEach(function (line) {
      process.stderr.write(line + "\n");
    });
  });
  process.stderr.write(
    "\nlint failed: " +
      problems
        .map(function (problem) {
          return problem.check;
        })
        .join(", ") +
      "\n"
  );
  process.exit(1);
}

console.log(
  "lint passed (syntax: " +
    jsFiles.length +
    " files, no duplicate declarations, " +
    luaSummary +
    ", no " +
    JSDOM_NAME +
    ", only known kinds of file under src/, no import cycle, kebab-case .ts names, no package imports in bin/)"
);
