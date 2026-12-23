/*
 * read-when: Changing where a command finds this clone's own files, or how it starts another lahe process.
 */

import path from "node:path";

export const CLONE: string = path.join(import.meta.dirname, "..", "..", "..");
export const BIN: string = path.join(CLONE, "bin", "lahe.js");
