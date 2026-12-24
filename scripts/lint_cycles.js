/*
 * read-when: Lint reports an import cycle under src/, or you are changing that check.
 */

// Lint check 6: no .ts file under src/ imports itself through others. Neither
// the compiler nor ESLint reports a cycle, and in one a module can read a
// constant of another before it has a value. An import of types alone is gone
// when the code runs, so it does not count; nor does import(), which runs later.

"use strict";

const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

function importsOf(file) {
  const tree = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest);
  return tree.statements
    .filter((s) => (ts.isImportDeclaration(s) && !s.importClause?.isTypeOnly) || (ts.isExportDeclaration(s) && !s.isTypeOnly))
    .filter((s) => s.moduleSpecifier && s.moduleSpecifier.text.startsWith("."))
    .map((s) => path.resolve(path.dirname(file), s.moduleSpecifier.text));
}

/** Each cycle met among the files, as the list of files it runs through, the first one named again at its end. */
function importCycles(files) {
  const imports = new Map(files.map((file) => [path.resolve(file), importsOf(file)]));
  const done = new Set();
  const cycles = [];
  function visit(file, trail) {
    if (trail.includes(file)) cycles.push(trail.slice(trail.indexOf(file)).concat(file));
    if (done.has(file) || trail.includes(file)) return;
    for (const next of imports.get(file) ?? []) visit(next, trail.concat(file));
    done.add(file);
  }
  for (const file of imports.keys()) visit(file, []);
  return cycles;
}

module.exports = { importCycles };
