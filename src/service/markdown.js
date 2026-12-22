// read-when: Never edit this; it forwards to the Markdown page modules in src/server/rendering/.

"use strict";

module.exports = Object.assign(
  {},
  require("../server/rendering/markdown.ts"),
  require("../server/rendering/markdown-source.ts"),
  require("../server/rendering/frontmatter.ts"),
  require("../server/rendering/entities.ts"),
  require("../server/rendering/doc-style.ts"),
  require("../server/rendering/artifact.ts")
);
