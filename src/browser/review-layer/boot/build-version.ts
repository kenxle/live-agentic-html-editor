/*
 * read-when: Changing what version Lahe says it is, in a page or in a test.
 */

declare const LAHE_BUILD: string;

export const VERSION: string = typeof LAHE_BUILD === "undefined" ? "0.0.0-dev" : LAHE_BUILD;
