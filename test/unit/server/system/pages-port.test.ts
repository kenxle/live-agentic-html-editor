/*
 * read-when: Changing src/server/system/pages-port.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { PAGES } from "../../../../src/contract/site-addresses.ts";
import { pagesPortFrom } from "../../../../src/server/system/pages-port.ts";

function configured(t: TestContext, value: string | undefined): void {
  const prior = process.env[PAGES.PORT_ENV];
  const set = (to: string | undefined): void => {
    if (to === undefined) Reflect.deleteProperty(process.env, PAGES.PORT_ENV);
    else process.env[PAGES.PORT_ENV] = to;
  };
  set(value);
  t.after(() => {
    set(prior);
  });
}

test("a server on a free API port takes a free pages port, never 1483", (t) => {
  configured(t, undefined);
  assert.equal(pagesPortFrom({ port: 0 }), 0);
  configured(t, "2000");
  assert.equal(pagesPortFrom({ port: 0 }), 0);
});

test("a pages port given outright wins, and the default stays 1483 for a real server", (t) => {
  configured(t, undefined);
  assert.equal(pagesPortFrom({ port: 0, pagesPort: 5555 }), 5555);
  assert.equal(pagesPortFrom({ port: 7817, pagesPort: 0 }), 0);
  assert.equal(pagesPortFrom({ port: 7817 }), 1483);
  assert.equal(pagesPortFrom({}), 1483);
});

test("LAHE_PAGES_PORT sets the pages port of a real server, when it is a number", (t) => {
  configured(t, "0");
  assert.equal(pagesPortFrom({ port: 7817 }), 0);
  for (const useless of ["", "http", "14.5"]) {
    configured(t, useless);
    assert.equal(pagesPortFrom({ port: 7817 }), 1483, useless);
  }
});
