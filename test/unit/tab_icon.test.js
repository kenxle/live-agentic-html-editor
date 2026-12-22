// read-when: Changing how a page gets its tab icon (src/server/rendering/tab-icon.ts), or when its test fails.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const tabIcon = require("../../src/service/tab_icon.js");
const markdown = require("../../src/service/markdown.js");

test("a rendered Markdown document carries the same icon the module spells", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-tab-icon-"));
  const source = path.join(root, "note.md");
  fs.writeFileSync(source, "# A note\n\nBody.\n");
  const html = markdown.render(source);
  assert.ok(html.includes(tabIcon.TAB_ICON_LINK));
  assert.equal(tabIcon.withTabIcon(html), html);
});
