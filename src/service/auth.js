// read-when: Following an old require of the auth module to where it moved.

module.exports = Object.assign(
  {},
  require("../server/http/auth.ts"),
  require("../server/http/catalog-check.ts"),
  require("../server/http/site-check.ts"),
  require("../server/http/proof.ts")
);
