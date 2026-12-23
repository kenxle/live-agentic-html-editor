/*
 * read-when: Changing src/server/http/page-addresses.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { TestContext } from "node:test";
import { test } from "node:test";
import { siteOrigin } from "../../../../src/contract/site-addresses.ts";
import { createPageAddresses } from "../../../../src/server/http/page-addresses.ts";
import type { PageAddresses } from "../../../../src/server/http/page-addresses.ts";
import { rig } from "./support/rig.ts";

const PAGES_PORT = 1483;

interface Made {
  readonly addresses: PageAddresses;
  readonly origin: string;
  readonly short: string;
  readonly retire: () => void;
}

function made(t: TestContext, lahe: boolean): Made {
  const world = rig(t);
  const folder = path.join(world.root, "docs");
  fs.mkdirSync(folder);
  const file = path.join(folder, "a.html");
  fs.writeFileSync(file, "<p>a</p>");
  world.make("r_here", undefined, file);
  world.make("r_elsewhere");
  const bound = world.deps.sites.bind({ root: folder, mode: "folder", entry: "a.html" });
  const addresses = createPageAddresses({
    dir: world.dir,
    reviews: world.deps.reviews,
    sites: world.deps.sites,
    pagesPort: PAGES_PORT,
    addresses: { laheNamesVerified: () => lahe }
  });
  return {
    addresses,
    origin: siteOrigin(bound.name, PAGES_PORT),
    short: "http://" + bound.name + ".lahe:" + String(PAGES_PORT),
    retire: () => {
      world.deps.reviews.retire("r_here");
    }
  };
}

test("a site is good for a review that could answer on it, and for no other", (t) => {
  const { addresses, origin } = made(t, false);
  assert.equal(addresses.siteOriginAllowed("r_here", origin), true);
  assert.equal(addresses.siteOriginAllowed("r_elsewhere", origin), false);
  assert.equal(addresses.siteOriginAllowed("r_nobody", origin), false);
  assert.equal(addresses.siteOriginAllowed("r_here", "http://nothing.lahe.localhost:1483"), false);
  assert.equal(addresses.siteOriginAllowed("r_here", "https://evil.example"), false);
});

test("a .lahe address counts only while .lahe is proved", (t) => {
  const off = made(t, false);
  assert.equal(off.addresses.siteOriginAllowed("r_here", off.short), false);
  assert.equal(off.addresses.mayAsk(off.short), false);
  const on = made(t, true);
  assert.equal(on.addresses.siteOriginAllowed("r_here", on.short), true);
  assert.equal(on.addresses.mayAsk(on.short), true);
});

test("an origin may ask when a review holds it or it is a site's, and only then", (t) => {
  const { addresses, origin } = made(t, false);
  assert.equal(addresses.mayAsk("null"), true, "a review accepts pages opened from disk");
  assert.equal(addresses.mayAsk(origin), true);
  assert.equal(addresses.mayAsk("https://evil.example"), false);
  assert.equal(addresses.mayAsk(""), false);
});

test("a fault is readable by an origin that may ask, never at a Library path", (t) => {
  const { addresses, origin } = made(t, false);
  assert.equal(addresses.readableBy("/lahe/v1/events", origin), origin);
  assert.equal(addresses.readableBy("/lahe/v1/events", "https://evil.example"), null);
  assert.equal(addresses.readableBy("/lahe/v1/events", undefined), null);
  assert.equal(addresses.readableBy("/lahe/v1/catalog/list", origin), null);
});

test("only the address a retired review would answer at is told that it is retired", (t) => {
  const { addresses, origin, retire } = made(t, false);
  assert.deepEqual(addresses.about("r_here", origin, true), { known: true, retired: false });
  retire();
  assert.deepEqual(addresses.about("r_here", origin, false), { known: false, retired: true });
  assert.deepEqual(addresses.about("r_here", "https://evil.example", false), { known: false, retired: false });
  assert.deepEqual(addresses.about("r_elsewhere", origin, false), { known: false, retired: false });
});
