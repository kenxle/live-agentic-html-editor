/*
 * read-when: Changing src/cli/add/target.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { classify, originsFor, withLoopbackTwins } from "../../../../src/cli/add/target.ts";
import { folder } from "../server/rig.ts";

function write(dir: string, name: string): string {
  const file = path.join(dir, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "<!doctype html><p>page</p>\n");
  return file;
}

describe("what a target is", () => {
  test("a folder with pages of its own is a site, and one without is an app", (t) => {
    const site = folder(t);
    const page = write(site, "index.html");
    assert.equal(classify(site), "static-folder");
    assert.equal(classify(page), "static");
    const project = folder(t);
    const manifest = write(project, "package.json");
    assert.equal(classify(project), "dev-server");
    assert.equal(classify(manifest), "dev-server");
    write(project, "pages/deep.html");
    assert.equal(classify(project), "dev-server", "a page further down does not count");
  });
});

describe("the origins of a review", () => {
  test("a localhost origin brings its 127.0.0.1 twin, and the reverse", () => {
    assert.deepEqual(withLoopbackTwins(["http://localhost:8899"]), ["http://localhost:8899", "http://127.0.0.1:8899"]);
    assert.deepEqual(withLoopbackTwins(["http://127.0.0.1:3000"]), ["http://127.0.0.1:3000", "http://localhost:3000"]);
  });

  test("twins are not there twice, ports stay, and other hosts pass through", () => {
    assert.deepEqual(withLoopbackTwins(["http://localhost:8899", "http://127.0.0.1:8899"]), ["http://localhost:8899", "http://127.0.0.1:8899"]);
    assert.deepEqual(withLoopbackTwins(["http://localhost"]), ["http://localhost", "http://127.0.0.1"]);
    assert.deepEqual(withLoopbackTwins(["https://dev.example.test:4443"]), ["https://dev.example.test:4443"]);
    assert.deepEqual(withLoopbackTwins([]), []);
  });

  test("a page from disk always has null, an app has the usual two when nobody said, and a served page has null alone", () => {
    assert.deepEqual(originsFor("static", [], false).origins, ["null"]);
    assert.deepEqual(originsFor("static", ["http://localhost:1"], false).origins, ["null", "http://localhost:1", "http://127.0.0.1:1"]);
    assert.deepEqual(originsFor("dev-server", ["http://localhost:1"], false).origins, ["http://localhost:1", "http://127.0.0.1:1"]);
    assert.deepEqual(originsFor("dev-server", [], false).origins, ["http://localhost:3000", "http://127.0.0.1:3000"]);
    assert.match(originsFor("dev-server", [], false).note, /nobody said/);
    assert.deepEqual(originsFor("static-folder", ["http://localhost:1"], true).origins, ["null"]);
  });
});
