// read-when: Following an old require of the menu bar module to where it moved.
"use strict";

module.exports = Object.assign(
  {},
  require("../server/menu-bar/build.ts"),
  require("../server/menu-bar/app.ts"),
  require("../server/menu-bar/rebuild-tick.ts")
);
