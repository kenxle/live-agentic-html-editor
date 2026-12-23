// read-when: Following an old require of the Library's site tools to where they moved.

module.exports = Object.assign({}, require("../server/library/sites.ts"), {
  PAGE_EXTENSIONS: require("../server/library/site-plan.ts").PAGE_EXTENSIONS
});
