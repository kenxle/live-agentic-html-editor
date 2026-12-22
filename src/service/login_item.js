// read-when: Looking for the login item, the service manager calls, install.json, the stop marker, the admin steps or the quiet moment under their old path.
"use strict";

module.exports = Object.assign(
  {},
  require("../server/system/login-item.ts"),
  require("../server/system/service-manager.ts"),
  require("../server/system/install-record.ts"),
  require("../server/system/stop-hold.ts"),
  require("../server/system/admin-steps.ts"),
  require("../server/system/quiet-moment.ts")
);

