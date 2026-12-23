// read-when: Following an old require of the catalog_launch module to where it moved.

module.exports = Object.assign({}, require("../server/library/launch.ts"), require("../server/library/launch-handoff.ts"));
