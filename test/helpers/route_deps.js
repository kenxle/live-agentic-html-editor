// read-when: Calling a route handler from a test without a running server.
//
// Every part a handler is given (src/server/http/route-types.ts, RouteDeps),
// over the state folder of the log that is passed in. What a test passes wins.

"use strict";

const agentSessions = require("../../src/service/agent_sessions.js");
const authModule = require("../../src/service/auth.js");
const catalogRequests = require("../../src/service/catalog_requests.js");
const sitesModule = require("../../src/service/sites.js");

function routeDeps(given) {
  const dir = given.dir || given.log.dir;
  return Object.assign(
    {
      dir: dir,
      agentSessions: agentSessions.createStore({ dir: dir }),
      library: { source: "" },
      catalog: authModule.createCatalogState(),
      catalogActions: {},
      catalogQueue: catalogRequests.createQueue({ dir: dir }),
      summary: { read: () => ({}) },
      sites: sitesModule.createSites({ dir: dir }),
      printedPort: () => null,
      now: () => Date.now(),
      version: "0.0.0-test",
      startedAt: new Date().toISOString()
    },
    given
  );
}

module.exports = { routeDeps };
