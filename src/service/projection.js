// read-when: Never edit this; it forwards to the projection modules of src/server/store/.

"use strict";

module.exports = Object.assign({},
  require("../server/store/projection.ts"),
  require("../server/store/projector.ts"),
  require("../server/store/review-projection.ts"),
  require("../server/store/review-fold.ts"));
