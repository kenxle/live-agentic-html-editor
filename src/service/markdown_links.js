// read-when: Following an old require of the link rules or the home boundary to where it moved.
"use strict";

module.exports = Object.assign(
  {},
  require("../server/sites/home-boundary.ts"),
  require("../server/rendering/markdown-links.ts")
);
