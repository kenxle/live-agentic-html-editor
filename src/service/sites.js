// read-when: Never edit this; it forwards to the site registry modules in src/server/sites/.

"use strict";

module.exports = Object.assign(
  {},
  require("../server/sites/sites.ts"),
  require("../server/sites/site-entry.ts"),
  require("../server/sites/site-names.ts"),
  require("../server/sites/registry-files.ts"),
  require("../server/sites/worktree.ts"),
  require("../server/sites/cli-secret.ts")
);
