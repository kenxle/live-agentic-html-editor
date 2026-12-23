// read-when: Never edit this; it forwards to the handled check modules of src/server/store/.

"use strict";

module.exports = Object.assign({},
  require("../server/store/handled-check.ts"),
  require("../server/store/page-verdict.ts"),
  require("../server/store/page-reading.ts"));
