// read-when: Following an old require of the installed document styles to where they moved.
"use strict";

module.exports = Object.assign(
  {},
  require("../server/rendering/style-check.ts"),
  require("../server/rendering/style-files.ts"),
  require("../server/rendering/style-install.ts"),
  require("../server/rendering/styles.ts")
);
