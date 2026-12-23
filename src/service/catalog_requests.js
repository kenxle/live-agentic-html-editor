// read-when: Following an old require of the catalog_requests module to where it moved.

module.exports = Object.assign({}, require("../server/library/requests.ts"), require("../server/library/attach.ts"));
