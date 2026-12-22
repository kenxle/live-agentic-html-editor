// read-when: Looking for the pandoc renderer under its old path.
"use strict";

module.exports = Object.assign(
  {},
  require("../server/rendering/pandoc-install.ts"),
  require("../server/rendering/pandoc-process.ts"),
  require("../server/rendering/pandoc.ts")
);

