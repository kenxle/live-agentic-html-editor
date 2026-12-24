/*
 * read-when: Lint says a file under src/ is of a kind that does not belong there, or you are changing that check.
 */

// Lint check 3: which kinds of file may stand under src/. The source is
// TypeScript only. A folder with a tsconfig.json is a project and owns its
// files; the pandoc filter is the one file of another kind that ships. Anything
// else is a stray: a script nobody converted, a note, a second package.json.
//
// WAITING names the old files the move to TypeScript left behind. Nothing loads
// them, and they go in one commit after the owner's yes. The list goes with them.

"use strict";

const fs = require("node:fs");
const path = require("node:path");

const KNOWN = [/\.ts$/, /\/tsconfig\.json$/, /^src\/server\/rendering\/lahe_render\.lua$/];
const WAITING = [
  /^src\/(?:shared|layer|service)\/.+\.js$/,
  /^src\/cli\/(?:commands\/)?[a-z_]+\.js$/,
  /^src\/(?:browser|contract|domain|server|cli(?:\/[a-z]+)?)\/package\.json$/
];

// What a machine or an editor leaves beside the source (.DS_Store, a swap file) is nobody's mistake.
const LEFT_BY_TOOLS = /^\.|(?:~|\.orig|\.bak|\.swp|\.rej)$/;

/** The files under `root`/src that are of no known kind, relative to `root`. */
function strayFiles(root, waiting = WAITING) {
  const known = KNOWN.concat(waiting);
  return fs.readdirSync(path.join(root, "src"), { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory() && !LEFT_BY_TOOLS.test(entry.name))
    .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"))
    .filter((file) => !known.some((kind) => kind.test(file)))
    .sort();
}

module.exports = { strayFiles };
