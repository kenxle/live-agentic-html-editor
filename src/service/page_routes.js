// read-when: Never edit this; it forwards to the site modules of src/server/sites/.

"use strict";

module.exports = Object.assign({},
  require("../server/sites/site-registry.ts"),
  require("../server/sites/page-paths.ts"),
  require("../server/sites/recorded-files.ts"),
  require("../server/sites/gone-worktree.ts"),
  require("../server/sites/moved-page.ts"),
  require("../server/sites/old-origins.ts"),
  require("../server/sites/page-files.ts"),
  require("../server/sites/file-review.ts"),
  require("../server/sites/page-records.ts"),
  require("../server/sites/named-files.ts"),
  require("../server/sites/page-render.ts"),
  require("../server/sites/site-render.ts"),
  require("../server/sites/served-tag.ts"),
  require("../server/sites/page-answers.ts"),
  require("../server/sites/page-routes.ts"),
  require("../server/sites/lahe-pages.ts"));
