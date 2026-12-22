/*
 * read-when: Changing how the old path src/layer/protect.js hands on to the TypeScript modules.
 */

"use strict";

module.exports = Object.assign(
  {},
  require("../browser/review-layer/protection/protect.ts"),
  require("../browser/review-layer/protection/page-guard.ts"),
  require("../browser/review-layer/protection/morph-frameworks.ts"),
  require("../browser/review-layer/protection/region-key.ts")
);

require("./replay.js");
