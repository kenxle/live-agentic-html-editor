// read-when: Following an old require of the agent_sessions module to where it moved.

module.exports = Object.assign(
  {},
  require("../server/sessions/agent-sessions.ts"),
  require("../server/sessions/session-names.ts"),
  require("../server/sessions/monitor-files.ts"),
  require("../server/sessions/liveness.ts"),
  require("../server/sessions/command-block.ts")
);
