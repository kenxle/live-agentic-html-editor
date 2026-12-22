/*
 * read-when: Changing src/server/rendering/markdown-links.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { classify, createRegistry, FILE_LIMIT, mountPrefix } from "../../../../src/server/rendering/markdown-links.ts";
import type { InertReason, LinkRegistry, LinkVerdict } from "../../../../src/server/rendering/markdown-links.ts";

function tempDir(prefix: string): string {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

function useHome(t: TestContext): string {
  const home = tempDir("lahe-links-home-");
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

function translated(verdict: LinkVerdict): { readonly url: string; readonly dir: string; readonly target: string } {
  assert.equal(verdict.kind, "translate");
  return verdict;
}

function reasonOf(verdict: LinkVerdict): InertReason {
  assert.equal(verdict.kind, "inert");
  return verdict.reason;
}

test("link classification keeps in-folder links, translates local ones, and leaves the rest alone", (t) => {
  const home = useHome(t);
  const skills = path.join(home, "skills");
  const source = path.join(skills, "lahe");
  write(path.join(source, "SKILL.md"), "# Skill\n");
  write(path.join(source, "references", "document-templates.md"), "# Templates\n");
  write(path.join(skills, "crucible", "SKILL.md"), "# Crucible\n");
  const registry = createRegistry({});

  assert.equal(classify("https://example.com", source, registry).kind, "external");
  assert.equal(classify("mailto:someone@example.com", source, registry).kind, "external");
  assert.equal(classify("//example.com/x", source, registry).kind, "external");
  assert.equal(classify("", source, registry).kind, "external");
  assert.equal(classify(undefined, source, registry).kind, "external");
  assert.equal(classify("#a-heading", source, registry).kind, "anchor");
  assert.equal(classify("?query", source, registry).kind, "anchor");
  assert.equal(
    classify("references/document-templates.md", source, registry).kind,
    "relative",
    "a link inside the document's own folder keeps the behavior it always had"
  );

  const sibling = translated(classify("../crucible/SKILL.md", source, registry));
  assert.equal(sibling.dir, path.join(skills, "crucible"));
  assert.equal(sibling.url, mountPrefix(sibling.dir) + "SKILL.md");

  const absolute = translated(classify(path.join(skills, "crucible", "SKILL.md"), source, registry));
  assert.equal(absolute.url, sibling.url, "the same folder is mounted once and reused");
  assert.equal(registry.added.length, 1);

  const anchored = translated(classify("../crucible/SKILL.md#step-two", source, registry));
  assert.equal(anchored.url, sibling.url + "#step-two", "a fragment rides along with the translation");
});

test("a percent-encoded path is decoded, and one that does not decode is used as written", (t) => {
  const home = useHome(t);
  const source = path.join(home, "docs");
  write(path.join(home, "other", "a b.md"), "# a\n");
  write(path.join(home, "other", "100%.md"), "# b\n");
  const registry = createRegistry({});
  assert.equal(translated(classify("../other/a%20b.md?v=2", source, registry)).url, mountPrefix(path.join(home, "other")) + "a%20b.md?v=2");
  assert.equal(translated(classify("../other/100%.md", source, registry)).target, path.join(home, "other", "100%.md"));
});

test("a local link the mount rules refuse renders inert instead of pointing at a 404", (t) => {
  const home = useHome(t);
  const source = path.join(home, "docs");
  write(path.join(source, "guide.md"), "# Guide\n");
  const outside = tempDir("lahe-links-outside-");
  write(path.join(outside, "secret.md"), "# Outside\n");
  fs.symlinkSync(path.join(outside, "secret.md"), path.join(source, "escape.md"));
  const elsewhere = path.join(home, "elsewhere");
  const registry = createRegistry({});

  assert.equal(reasonOf(classify("../nothing/here.md", source, registry)), "missing");
  assert.equal(reasonOf(classify(path.join(outside, "secret.md"), source, registry)), "outside-home");
  assert.equal(reasonOf(classify("../docs/escape.md", elsewhere, registry)), "outside-home");
  assert.equal(
    reasonOf(classify(path.join(source, "escape.md"), elsewhere, registry)),
    "outside-home",
    "the real path decides, so a symlink cannot walk out of home"
  );
  assert.equal(reasonOf(classify(path.join(home, "docs"), source, registry)), "not-a-file");
  assert.equal(registry.added.length, 0, "a refused link registers no mount");
});

test("each inert reason, and the first one that fits wins", (t) => {
  const home = useHome(t);
  const source = path.join(home, "site");
  write(path.join(source, "index.md"), "# i\n");
  write(path.join(home, ".ssh", "id.md"), "key\n");
  fs.mkdirSync(path.join(home, ".ssh", "folder"), { recursive: true });
  const outside = tempDir("lahe-links-outside-");
  write(path.join(outside, "o.md"), "o\n");
  fs.mkdirSync(path.join(outside, "folder"));
  write(path.join(home, "away", "a.md"), "a\n");
  const plain = createRegistry({});

  assert.equal(reasonOf(classify(path.join(home, "no", "file.md"), source, plain)), "missing");
  assert.equal(reasonOf(classify(path.join(home, ".ssh", "folder"), source, plain)), "not-a-file");
  assert.equal(reasonOf(classify(path.join(outside, "folder"), source, plain)), "not-a-file");
  assert.equal(reasonOf(classify(path.join(outside, "o.md"), source, plain)), "outside-home");
  assert.equal(reasonOf(classify(path.join(home, ".ssh", "id.md"), source, plain)), "secret");

  const notes = createRegistry({ follow: false, mounts: { "/": source } });
  assert.equal(reasonOf(classify("../away/a.md", source, notes)), "no-follow");
  assert.equal(reasonOf(classify("../.ssh/id.md", source, notes)), "secret");
  const inert = classify("../away/a.md", source, notes);
  assert.equal(inert.kind, "inert");
  assert.equal(inert.target, path.join(home, "away", "a.md"));
});

test("a link to a hidden location is translated like any other", (t) => {
  const home = useHome(t);
  const source = path.join(home, "docs");
  write(path.join(source, "guide.md"), "# Guide\n");
  write(path.join(source, ".drafts", "plan.md"), "# Plan\n");
  const hiddenFile = path.join(home, ".config", "notes", ".todo.md");
  write(hiddenFile, "# Hidden\n");
  const registry = createRegistry({});

  const hidden = translated(classify(hiddenFile, source, registry));
  assert.equal(hidden.url, mountPrefix(path.dirname(hiddenFile)) + ".todo.md");
  assert.equal(registry.added.length, 1, "the hidden folder is mounted like any other");
  assert.ok(registry.linked.includes(hiddenFile));

  assert.equal(classify(".drafts/plan.md", source, registry).kind, "relative");
  assert.ok(registry.linked.includes(path.join(source, ".drafts", "plan.md")), "a relative link into a hidden folder is noted");
});

function manyFiles(home: string, registry: LinkRegistry, source: string, count: number): LinkVerdict[] {
  const results: LinkVerdict[] = [];
  for (let i = 0; i < count; i += 1) {
    write(path.join(home, "folder", "doc-" + String(i) + ".md"), "# Doc\n");
    results.push(classify("../folder/doc-" + String(i) + ".md", source, registry));
  }
  return results;
}

test("a render may name at most 256 files under mounts: links past it are inert, counted, and do not fail the render", (t) => {
  const home = useHome(t);
  const source = path.join(home, "docs");
  write(path.join(source, "index.md"), "# Index\n");
  const registry = createRegistry({});
  const results = manyFiles(home, registry, source, FILE_LIMIT + 3);
  assert.equal(FILE_LIMIT, 256);
  assert.equal(registry.added.length, 1, "one folder, one mount, however many files");
  assert.equal(registry.past, 3);
  const over = results[FILE_LIMIT];
  assert.ok(over !== undefined);
  assert.equal(reasonOf(over), "too-many");
  assert.equal(results[0]?.kind, "translate");
  assert.equal(classify("../folder/doc-0.md", source, registry).kind, "translate", "a file already named does not count twice");
});

test("one refused file linked twice is counted once", (t) => {
  const home = useHome(t);
  const source = path.join(home, "docs");
  write(path.join(source, "index.md"), "# Index\n");
  const registry = createRegistry({});
  manyFiles(home, registry, source, FILE_LIMIT + 1);
  const name = "../folder/doc-" + String(FILE_LIMIT) + ".md";
  assert.equal(registry.past, 1);
  assert.equal(reasonOf(classify(name, source, registry)), "too-many");
  assert.equal(reasonOf(classify(name + "#part", source, registry)), "too-many");
  fs.symlinkSync(path.join(home, "folder", "doc-" + String(FILE_LIMIT) + ".md"), path.join(home, "folder", "again.md"));
  assert.equal(reasonOf(classify("../folder/again.md", source, registry)), "too-many");
  assert.equal(registry.past, 1);
});

test("a link in the page's own folder counts only when the page is served through a mount", (t) => {
  const home = useHome(t);
  const source = path.join(home, "docs");
  write(path.join(source, "own.md"), "# own\n");
  const plain = createRegistry({});
  manyFiles(home, plain, source, FILE_LIMIT);
  assert.equal(classify("own.md", source, plain).kind, "relative");
  const mounted = createRegistry({ inMount: true });
  manyFiles(home, mounted, source, FILE_LIMIT);
  assert.equal(reasonOf(classify("own.md", source, mounted)), "too-many");
});

test("a page with one link a thousand times asks the disk about it once, and the home folder once", (t) => {
  const home = useHome(t);
  const source = path.join(home, "docs");
  write(path.join(source, "index.md"), "# Index\n");
  write(path.join(source, "near.md"), "# near\n");
  write(path.join(home, "other", "far.md"), "# far\n");
  const registry = createRegistry({});
  const real = fs.realpathSync.native;
  const asked: string[] = [];
  t.mock.method(fs.realpathSync, "native", (file: string) => {
    asked.push(file);
    return real(file);
  });
  const first = classify("../other/far.md", source, registry);
  const near = classify("near.md", source, registry);
  const after = asked.length;
  for (let i = 0; i < 1000; i += 1) {
    assert.deepEqual(classify("../other/far.md", source, registry), first);
    assert.deepEqual(classify("near.md", source, registry), near);
  }
  assert.equal(asked.length, after, "no further disk questions");
  assert.equal(asked.filter((file) => file === home).length, 1, "the home folder is resolved once");
});

test("the number of folders a page links into is no longer limited", (t) => {
  const home = useHome(t);
  const source = path.join(home, "docs");
  write(path.join(source, "index.md"), "# Index\n");
  const registry = createRegistry({});
  for (let i = 0; i < 100; i += 1) {
    write(path.join(home, "folder-" + String(i), "doc.md"), "# Doc\n");
    assert.equal(classify("../folder-" + String(i) + "/doc.md", source, registry).kind, "translate");
  }
  assert.equal(registry.added.length, 100);
});

test("a folder inside one already mounted uses the deepest such mount", (t) => {
  const home = useHome(t);
  const source = path.join(home, "docs");
  write(path.join(source, "index.md"), "# Index\n");
  write(path.join(home, "a", "b", "c", "x.md"), "x\n");
  const registry = createRegistry({ mounts: { "/outer/": path.join(home, "a"), "/inner/": path.join(home, "a", "b") } });
  assert.equal(translated(classify("../a/b/c/x.md", source, registry)).url, "/inner/c/x.md");
  assert.equal(registry.added.length, 0);
});

test("a registry that does not follow links reuses the served root and refuses every other folder", (t) => {
  const home = useHome(t);
  const project = path.join(home, "project");
  const source = path.join(project, "docs");
  write(path.join(source, "index.md"), "# Index\n");
  const registry = createRegistry({ mounts: { "/": project }, follow: false });
  for (let i = 0; i < 5; i += 1) {
    const target = write(path.join(project, "skills", "skill " + String(i), "SKILL.md"), "# Skill\n");
    const result = translated(classify("../skills/skill " + String(i) + "/SKILL.md#details", source, registry));
    assert.equal(result.url, "/skills/skill%20" + String(i) + "/SKILL.md#details");
    assert.ok(registry.linked.includes(target));
  }
  assert.equal(registry.added.length, 0);
  write(path.join(home, "project-other", "SECRET.md"), "# Outside this site\n");
  assert.equal(reasonOf(classify("../../project-other/SECRET.md", source, registry)), "no-follow");
  assert.equal(registry.added.length, 0);
});

test("linked names each page once in order, and never a secret, a folder or a data file", (t) => {
  const home = useHome(t);
  const source = path.join(home, "docs");
  write(path.join(source, "one.md"), "1\n");
  write(path.join(source, "data.json"), "{}\n");
  write(path.join(home, "other", "two.html"), "2\n");
  fs.mkdirSync(path.join(source, "sub"));
  write(path.join(home, ".ssh", "s.md"), "s\n");
  fs.symlinkSync(path.join(home, "other", "two.html"), path.join(source, "out.html"));
  const registry = createRegistry({});
  for (const href of ["../other/two.html", "one.md", "one.md#x", "data.json", "sub", "gone.md", "out.html", "../.ssh/s.md"]) {
    classify(href, source, registry);
  }
  assert.deepEqual([...registry.linked], [path.join(home, "other", "two.html"), path.join(source, "one.md")]);
});

test("only http, https, mailto and tel links render as links; every other scheme renders as text", (t) => {
  const home = useHome(t);
  const source = path.join(home, "notes");
  const registry = createRegistry({});
  const allowed = ["https://example.com", "http://example.com", "mailto:a@example.com", "tel:+15555550100", "//example.com/x", "#a-heading"];
  for (const href of allowed) {
    assert.notEqual(classify(href, source, registry).kind, "blocked", href + " is allowed");
  }
  const refused: Record<string, string> = {
    "javascript:alert(1)": "javascript",
    "JaVaScRiPt:alert(1)": "javascript",
    " javascript:alert(1)": "javascript",
    "\u0001javascript:alert(1)": "javascript",
    "java\tscript:alert(1)": "javascript",
    "java\nscript:alert(1)": "javascript",
    "data:text/html,<b>hi</b>": "data",
    "vbscript:msgbox(1)": "vbscript",
    "vscode://file/x": "vscode",
    "file:///etc/passwd": "file"
  };
  for (const [href, scheme] of Object.entries(refused)) {
    assert.deepEqual(classify(href, source, registry), { kind: "blocked", scheme }, JSON.stringify(href));
  }
});
