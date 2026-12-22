/*
 * read-when: Removing this forwarder, or when something still requires src/layer/style_switch.js.
 */

module.exports = Object.assign(
  {},
  require("../browser/review-layer/rail/style-switch.ts"),
  require("../browser/review-layer/rail/style-panel.ts"),
  require("../browser/review-layer/rail/style-request.ts")
);
