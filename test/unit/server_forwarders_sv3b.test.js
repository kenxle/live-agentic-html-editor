// read-when: Changing one of the old paths SV3b forwards to src/server (site registry, Markdown), or when this test fails.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const FORWARDERS = {
  "../../src/service/sites.js": [
    "../../src/server/sites/sites.ts",
    "../../src/server/sites/site-entry.ts",
    "../../src/server/sites/site-names.ts",
    "../../src/server/sites/registry-files.ts",
    "../../src/server/sites/worktree.ts",
    "../../src/server/sites/cli-secret.ts"
  ],
  "../../src/service/site_index.js": ["../../src/server/sites/site-index.ts"],
  "../../src/service/markdown.js": [
    "../../src/server/rendering/markdown.ts",
    "../../src/server/rendering/markdown-source.ts",
    "../../src/server/rendering/frontmatter.ts",
    "../../src/server/rendering/entities.ts",
    "../../src/server/rendering/doc-style.ts",
    "../../src/server/rendering/artifact.ts"
  ]
};

for (const [old, modules] of Object.entries(FORWARDERS)) {
  test(old.replace("../../", "") + " holds every name of its modules", () => {
    const forwarder = require(old);
    const names = modules.flatMap((file) => Object.keys(require(file)));
    assert.equal(new Set(names).size, names.length, "no two modules export one name");
    assert.deepEqual(Object.keys(forwarder).sort(), names.sort());
    if (modules.length === 1) return;
    const real = forwarder[names[0]];
    forwarder[names[0]] = "replaced";
    assert.equal(forwarder[names[0]], "replaced");
    forwarder[names[0]] = real;
  });
}
