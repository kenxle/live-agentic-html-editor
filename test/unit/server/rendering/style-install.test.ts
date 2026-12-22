/*
 * read-when: Changing src/server/rendering/style-install.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import childProcess from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { LIMITS } from "../../../../src/server/rendering/style-check.ts";
import { idFromFolderName, install, readStyleFolder } from "../../../../src/server/rendering/style-install.ts";
import type { InstallStep } from "../../../../src/server/rendering/style-install.ts";
import { ensureStylesRoot, stylesRoot } from "../../../../src/server/store/state-dir.ts";

const FIXTURES = path.join(import.meta.dirname, "..", "..", "..", "fixtures", "styles");

function tempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function tempState(): string {
  return path.join(tempDir("lahe-styles-state-"), "state");
}

function copyFixture(fixture: string, name?: string): string {
  const target = path.join(tempDir("lahe-styles-src-"), name ?? fixture);
  fs.cpSync(path.join(FIXTURES, fixture), target, { recursive: true });
  return target;
}

function assertRefused(result: { readonly ok: boolean; readonly reason?: string }, pattern: RegExp, label?: string): void {
  assert.equal(result.ok, false, (label ?? "") + " should be refused");
  assert.match(result.reason ?? "", pattern, label);
}

function lockPath(state: string, id: string): string {
  return path.join(stylesRoot(state), "." + id + ".lock");
}

function at(step: InstallStep, act: () => void): { readonly onStep: (reached: InstallStep) => void } {
  return {
    onStep: (reached) => {
      if (reached === step) act();
    }
  };
}

test("the id comes from the folder name: lowercased, spaces and underscores become hyphens", () => {
  assert.equal(idFromFolderName("Field Guide"), "field-guide");
  assert.equal(idFromFolderName("field_guide"), "field-guide");
  assert.equal(idFromFolderName("Textbook"), "textbook");
  assert.equal(idFromFolderName("bad.name"), null);
  assert.equal(idFromFolderName("-lead"), null);
});

test("V1: the fixture reads as a style: only the allowed files, the id from the folder name", () => {
  const folder = copyFixture("sample", "Sample");
  fs.mkdirSync(path.join(folder, "html"));
  fs.writeFileSync(path.join(folder, "html", "specimen.html"), "<p>x</p>");
  fs.mkdirSync(path.join(folder, "scripts"));
  fs.writeFileSync(path.join(folder, "scripts", "build.py"), "print(1)");
  fs.writeFileSync(path.join(folder, "fonts", "LICENSE"), "OFL");
  fs.writeFileSync(path.join(folder, ".DS_Store"), "x");
  fs.writeFileSync(path.join(folder, "fonts", ".DS_Store"), "x");

  const result = readStyleFolder(folder);
  assert.ok(result.ok);
  assert.equal(result.id, "sample");
  assert.equal(result.metadata.name, "Sample");
  assert.deepEqual(result.files.map((f) => f.rel).sort(), [
    "DESIGN.md",
    "LICENSE",
    "fonts/LICENSE",
    "fonts/sample-face.woff2",
    "metadata.json",
    "style.css"
  ]);
});

test("V2: folder refusals each carry their own reason", () => {
  const noSheet = copyFixture("sample");
  fs.renameSync(path.join(noSheet, "style.css"), path.join(noSheet, "styles.css"));
  assertRefused(readStyleFolder(noSheet), /style\.css/, "no style.css");

  const noMeta = copyFixture("sample");
  fs.renameSync(path.join(noMeta, "metadata.json"), path.join(noMeta, "meta.json"));
  assertRefused(readStyleFolder(noMeta), /metadata\.json/, "no metadata.json");

  const badJson = copyFixture("sample");
  fs.writeFileSync(path.join(badJson, "metadata.json"), "{ nope");
  assertRefused(readStyleFolder(badJson), /metadata\.json/, "metadata that is not JSON");

  const badId = copyFixture("sample", "bad.name");
  assertRefused(readStyleFolder(badId), /id|name/i, "a folder name that makes no id");

  const reserved = copyFixture("sample", "international");
  assertRefused(readStyleFolder(reserved), /International/, "the reserved id");

  const reservedCase = copyFixture("sample", "International");
  assertRefused(readStyleFolder(reservedCase), /International/, "the reserved id in capitals");

  const badSheet = copyFixture("sample");
  fs.appendFileSync(path.join(badSheet, "style.css"), '\na{background:url("https://example.com/x")}\n');
  assertRefused(readStyleFolder(badSheet), /url\(/, "a sheet that fetches");

  const ttf = copyFixture("sample");
  fs.writeFileSync(path.join(ttf, "fonts", "other.ttf"), "x");
  assertRefused(readStyleFolder(ttf), /woff2/, "a font that is not woff2");

  const badFontName = copyFixture("sample");
  fs.writeFileSync(path.join(badFontName, "fonts", "Upper Case.woff2"), "x");
  assertRefused(readStyleFolder(badFontName), /font/i, "a font name outside the pattern");
});

test("V2: a symlink at any level is refused", () => {
  const outside = path.join(tempDir("lahe-styles-outside-"), "secret.css");
  fs.writeFileSync(outside, "body{color:red}");

  const sheetLink = copyFixture("sample");
  fs.rmSync(path.join(sheetLink, "style.css"));
  fs.symlinkSync(outside, path.join(sheetLink, "style.css"));
  assertRefused(readStyleFolder(sheetLink), /symlink/, "style.css");

  const metaLink = copyFixture("sample");
  const realMeta = path.join(tempDir("lahe-styles-meta-"), "metadata.json");
  fs.copyFileSync(path.join(metaLink, "metadata.json"), realMeta);
  fs.rmSync(path.join(metaLink, "metadata.json"));
  fs.symlinkSync(realMeta, path.join(metaLink, "metadata.json"));
  assertRefused(readStyleFolder(metaLink), /symlink/, "metadata.json");

  const fontLink = copyFixture("sample");
  const realFont = path.join(tempDir("lahe-styles-font-"), "sample-face.woff2");
  fs.copyFileSync(path.join(fontLink, "fonts", "sample-face.woff2"), realFont);
  fs.rmSync(path.join(fontLink, "fonts", "sample-face.woff2"));
  fs.symlinkSync(realFont, path.join(fontLink, "fonts", "sample-face.woff2"));
  assertRefused(readStyleFolder(fontLink), /symlink/, "a font");

  const fontsDirLink = copyFixture("sample");
  const realFonts = tempDir("lahe-styles-fonts-");
  fs.cpSync(path.join(fontsDirLink, "fonts"), realFonts, { recursive: true });
  fs.rmSync(path.join(fontsDirLink, "fonts"), { recursive: true });
  fs.symlinkSync(realFonts, path.join(fontsDirLink, "fonts"));
  assertRefused(readStyleFolder(fontsDirLink), /symlink/, "the fonts folder");

  const designLink = copyFixture("sample");
  fs.rmSync(path.join(designLink, "DESIGN.md"));
  fs.symlinkSync(outside, path.join(designLink, "DESIGN.md"));
  assertRefused(readStyleFolder(designLink), /symlink/, "DESIGN.md");

  const real = copyFixture("sample");
  const folderLink = path.join(tempDir("lahe-styles-link-"), "sample");
  fs.symlinkSync(real, folderLink);
  assertRefused(readStyleFolder(folderLink), /symlink/, "the style folder itself");
});

test("V2: each size cap is refused", () => {
  const bigSheet = copyFixture("sample");
  fs.appendFileSync(path.join(bigSheet, "style.css"), "/*" + "x".repeat(LIMITS.sheetBytes) + "*/");
  assertRefused(readStyleFolder(bigSheet), /style\.css.*(large|MB|bytes)/i, "style.css over 1 MB");

  const bigMeta = copyFixture("sample");
  fs.writeFileSync(path.join(bigMeta, "metadata.json"), JSON.stringify({ name: "Sample", concept: "x".repeat(LIMITS.metadataBytes) }));
  assertRefused(readStyleFolder(bigMeta), /metadata\.json.*(large|KB|bytes)/i, "metadata over 64 KB");

  const bigFont = copyFixture("sample");
  fs.writeFileSync(path.join(bigFont, "fonts", "big.woff2"), Buffer.alloc(LIMITS.fontBytes + 1));
  assertRefused(readStyleFolder(bigFont), /big\.woff2.*(large|MB|bytes)/i, "a font over 2 MB");

  const manyFonts = copyFixture("sample");
  for (let i = 0; i < LIMITS.fontCount; i += 1) {
    fs.writeFileSync(path.join(manyFonts, "fonts", "extra-" + String(i) + ".woff2"), "x");
  }
  assertRefused(readStyleFolder(manyFonts), /fonts/i, "more than 16 fonts");
});

test("V1: install copies only the allowed files into the styles folder, owner-only", () => {
  const state = tempState();
  const folder = copyFixture("sample");
  fs.mkdirSync(path.join(folder, "screenshots"));
  fs.writeFileSync(path.join(folder, "screenshots", "a.png"), "x");

  const result = install(state, folder);
  assert.ok(result.ok);
  assert.equal(result.id, "sample");
  assert.equal(result.name, "Sample");
  assert.equal(result.replaced, false);

  const root = stylesRoot(state);
  const installed = path.join(root, "sample");
  const walk = (dir: string, prefix: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(path.join(dir, entry.name), prefix + entry.name + "/") : [prefix + entry.name]);
  assert.deepEqual(walk(installed, "").sort(), ["DESIGN.md", "LICENSE", "fonts/sample-face.woff2", "metadata.json", "style.css"]);
  assert.equal(fs.statSync(root).mode & 0o777, 0o700);
  assert.equal(fs.statSync(installed).mode & 0o777, 0o700);
  assert.equal(fs.statSync(path.join(installed, "style.css")).mode & 0o777, 0o600);
  assert.deepEqual(
    fs.readFileSync(path.join(installed, "style.css")),
    fs.readFileSync(path.join(FIXTURES, "sample", "style.css")),
    "the same bytes that were checked"
  );
});

test("install refuses the reserved id before touching the state directory", () => {
  const state = tempState();
  const result = install(state, copyFixture("sample", "international"));
  assert.equal(result.ok, false);
  assert.match(result.reason, /International/);
});

test("install leaves another add's lock alone", () => {
  const state = tempState();
  const replace = at("lock-held", () => {
    fs.writeFileSync(lockPath(state, "sample"), "someone-else\n");
  });
  assert.equal(install(state, copyFixture("sample"), replace).ok, true);
  assert.equal(fs.readFileSync(lockPath(state, "sample"), "utf8"), "someone-else\n");
});

test("a stale lock is taken over only if it still holds what was read", () => {
  const state = tempState();
  ensureStylesRoot(state);
  const lock = lockPath(state, "sample");
  fs.writeFileSync(lock, "dead-add\n");
  const old = new Date(Date.now() - 5 * 60 * 1000);
  fs.utimesSync(lock, old, old);
  const result = install(
    state,
    copyFixture("sample"),
    at("old-lock-read", () => {
      fs.writeFileSync(lock, "live-add\n");
    })
  );
  assertRefused(result, /another lahe style add/, "the live add's lock stands");
  assert.equal(fs.readFileSync(lock, "utf8"), "live-add\n");
  assert.equal(fs.existsSync(path.join(stylesRoot(state), "sample")), false);
});

test("every failure inside install is an answer with a reason, and leaves no .new- or .old- folder", () => {
  const state = tempState();
  assert.equal(install(state, copyFixture("sample")).ok, true);
  const first = install(
    state,
    copyFixture("sample"),
    at("folder-written", () => {
      const thrown: unknown = "not even an Error";
      throw thrown;
    })
  );
  assert.ok(!first.ok);
  assert.match(first.reason, /could not/, "a throw before the first rename");
  assert.equal(/\n\s+at /.test(first.reason), false, "no stack trace");

  const second = install(
    state,
    copyFixture("sample"),
    at("old-moved-aside", () => {
      throw new Error("disk full");
    })
  );
  assertRefused(second, /earlier install is kept/, "between the renames");
  assert.deepEqual(fs.readdirSync(stylesRoot(state)).sort(), ["sample"], "no temp, aside or lock left");
});

test("a styles folder that cannot be made is a refusal, not a thrown error", () => {
  const state = tempState();
  fs.mkdirSync(state, { recursive: true });
  fs.writeFileSync(path.join(state, "styles"), "not a folder");
  const result = install(state, copyFixture("sample"));
  assert.ok(!result.ok);
  assert.match(result.reason, /could not/, "a file system error before the lock");
  assert.equal(/\n\s+at /.test(result.reason), false, "no stack trace");
  assert.equal(fs.readFileSync(path.join(state, "styles"), "utf8"), "not a folder");
});

test("a font whose name looks like a licence (ofl-sans.woff2) is a font", () => {
  const folder = copyFixture("sample");
  fs.copyFileSync(path.join(folder, "fonts", "sample-face.woff2"), path.join(folder, "fonts", "ofl-sans.woff2"));
  fs.appendFileSync(path.join(folder, "style.css"), '\n@font-face{font-family:"O";src:url("./fonts/ofl-sans.woff2")}\n');
  const result = readStyleFolder(folder);
  assert.ok(result.ok);
  assert.ok(result.files.some((f) => f.rel === "fonts/ofl-sans.woff2"));
});

function deadPid(): number {
  const done = childProcess.spawnSync(process.execPath, ["-e", ""]);
  return done.pid;
}

function lockHeldBy(state: string, owner: number, ageMs: number): string {
  ensureStylesRoot(state);
  const lock = lockPath(state, "sample");
  fs.writeFileSync(lock, String(owner) + " 00112233445566778899aabbccddeeff\n");
  const when = new Date(Date.now() - ageMs);
  fs.utimesSync(lock, when, when);
  return lock;
}

test("a lock names the process that holds it", () => {
  const state = tempState();
  let held = "";
  const read = at("lock-held", () => {
    held = fs.readFileSync(lockPath(state, "sample"), "utf8");
  });
  assert.equal(install(state, copyFixture("sample"), read).ok, true);
  assert.match(held, new RegExp("^" + String(process.pid) + " [0-9a-f]{32}\n$"));
  assert.equal(fs.existsSync(lockPath(state, "sample")), false);
});

test("a slow add whose process is alive keeps its lock past a minute", () => {
  const state = tempState();
  const lock = lockHeldBy(state, process.pid, 5 * 60 * 1000);
  assertRefused(install(state, copyFixture("sample")), /another lahe style add of sample is running/);
  assert.ok(fs.existsSync(lock));
});

test("a lock whose owner is gone is taken over at once", () => {
  const state = tempState();
  lockHeldBy(state, deadPid(), 0);
  assert.equal(install(state, copyFixture("sample")).ok, true);
});

test("a lock past ten minutes is taken over though its pid is alive", () => {
  const state = tempState();
  lockHeldBy(state, process.pid, 11 * 60 * 1000);
  assert.equal(install(state, copyFixture("sample")).ok, true);
});

test("an add that took the lock between the read and the takeover keeps it", () => {
  const state = tempState();
  const lock = lockHeldBy(state, deadPid(), 0);
  const result = install(
    state,
    copyFixture("sample"),
    at("old-lock-read", () => {
      fs.writeFileSync(lock, String(process.pid) + " newer\n");
    })
  );
  assertRefused(result, /another lahe style add/);
  assert.equal(fs.readFileSync(lock, "utf8"), String(process.pid) + " newer\n");
  assert.deepEqual(fs.readdirSync(stylesRoot(state)), [".sample.lock"]);
});
