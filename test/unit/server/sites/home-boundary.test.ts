/*
 * read-when: Changing src/server/sites/home-boundary.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { createRegistry, classify } from "../../../../src/server/rendering/markdown-links.ts";
import {
  homeRoot,
  isPage,
  isSecretPath,
  mountableDir,
  SECRET_PATHS
} from "../../../../src/server/sites/home-boundary.ts";

function tempDir(prefix: string): string {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

function useHome(t: TestContext, value?: string): string {
  const home = value ?? tempDir("lahe-boundary-home-");
  const previous = process.env["LAHE_HOME_DIR"];
  process.env["LAHE_HOME_DIR"] = home;
  t.after(() => {
    if (previous === undefined) delete process.env["LAHE_HOME_DIR"];
    else process.env["LAHE_HOME_DIR"] = previous;
  });
  return home;
}

function write(file: string, body: string): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
  return file;
}

test("the home root is LAHE_HOME_DIR by its real path, and the user's home when that is not absolute", (t) => {
  const home = tempDir("lahe-boundary-real-");
  const link = path.join(tempDir("lahe-boundary-link-"), "home");
  fs.symlinkSync(home, link);
  useHome(t, link);
  assert.equal(homeRoot(), home);
  process.env["LAHE_HOME_DIR"] = "not/absolute";
  assert.equal(homeRoot(), fs.realpathSync(os.homedir()));
  process.env["LAHE_HOME_DIR"] = path.join(home, "never-made");
  assert.equal(homeRoot(), path.join(home, "never-made"));
});

test("only a folder under home by its real path may be mounted, hidden folders like any other", (t) => {
  const home = useHome(t);
  const outside = tempDir("lahe-boundary-outside-");
  fs.mkdirSync(path.join(home, ".config"), { recursive: true });
  fs.symlinkSync(outside, path.join(home, "way-out"));
  assert.equal(mountableDir(home), true);
  assert.equal(mountableDir(path.join(home, ".config")), true);
  assert.equal(mountableDir(outside), false);
  assert.equal(mountableDir(path.join(home, "way-out")), false);
  assert.equal(mountableDir(path.join(home, "missing")), false);
  assert.equal(mountableDir("relative/folder"), false);
  assert.equal(mountableDir(undefined), false);
  assert.equal(mountableDir(7), false);
});

test("a link to a file outside home is inert, and one into a hidden folder under home is a mount", (t) => {
  const home = useHome(t);
  const outside = tempDir("lahe-boundary-outside-");
  write(path.join(outside, "x.md"), "# outside\n");
  write(path.join(home, ".config", "notes.md"), "# hidden but home\n");
  const docDir = path.join(home, "ws", "repo");
  fs.mkdirSync(docDir, { recursive: true });
  const registry = createRegistry();
  assert.equal(classify(path.join(outside, "x.md"), docDir, registry).kind, "inert");
  assert.equal(classify("../../.config/notes.md", docDir, registry).kind, "translate");
});

test("every secret path is refused, itself and everything inside it, whether or not it exists", (t) => {
  const home = useHome(t);
  for (const relative of SECRET_PATHS) {
    const secret = path.join(home, relative);
    assert.equal(isSecretPath(secret), true, relative);
    assert.equal(isSecretPath(path.join(secret, "inside", "file")), true, relative + " inside");
    assert.equal(isSecretPath(secret + "-beside"), false, relative + " beside");
  }
  assert.equal(isSecretPath(path.join(home, "docs")), false);
  assert.equal(isSecretPath("relative/.ssh"), false);
  assert.equal(isSecretPath(undefined), false);
});

test("the folder a symlinked secret path leads to is refused, by either spelling", (t) => {
  const home = useHome(t);
  const vault = path.join(home, "vault");
  fs.mkdirSync(vault);
  fs.symlinkSync(vault, path.join(home, ".ssh"));
  assert.equal(isSecretPath(path.join(vault, "id")), true);
  assert.equal(isSecretPath(path.join(home, ".ssh", "id")), true);
});

test("a secret folder made after the roots were resolved is refused at once", (t) => {
  const home = useHome(t);
  assert.equal(isSecretPath(path.join(home, "docs")), false);
  fs.mkdirSync(path.join(home, ".aws"));
  assert.equal(isSecretPath(path.join(home, ".aws", "credentials")), true);
});

test("a page is a Markdown or HTML file, in any case", () => {
  for (const name of ["a.md", "a.MARKDOWN", "a.html", "a.HtM"]) assert.equal(isPage("/x/" + name), true, name);
  for (const name of ["a.js", "a.txt", "a.mdx", "a"]) assert.equal(isPage("/x/" + name), false, name);
});
