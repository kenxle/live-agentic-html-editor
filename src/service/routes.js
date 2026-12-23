// read-when: Never edit this; it forwards to the route modules of src/server/http/.

"use strict";

module.exports = Object.assign({},
  require("../server/http/routes.ts"),
  require("../server/http/route-match.ts"));
