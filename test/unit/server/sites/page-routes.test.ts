/*
 * read-when: Changing src/server/sites/page-routes.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { setImmediate as nextTurn } from "node:timers/promises";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { isSafeId } from "../../../../src/contract/safe-id.ts";
import { scriptTag } from "../../../../src/contract/script-tag.ts";
import { mountPrefix } from "../../../../src/server/rendering/markdown-links.ts";
import { createPageRoutes } from "../../../../src/server/sites/page-routes.ts";
import { activate, deactivate } from "../../../../src/server/sites/site-registry.ts";
import { createSites } from "../../../../src/server/sites/sites.ts";
import type { Sites } from "../../../../src/server/sites/sites.ts";

interface Answer {
  readonly status: number;
  readonly headers: http.IncomingHttpHeaders;
  readonly body: string;
}

interface World {
  readonly home: string;
  readonly state: string;
  readonly root: string;
  readonly far: string;
  readonly name: string;
  readonly sites: Sites;
  readonly lines: string[];
  ask(asked: string, options?: { readonly method?: string; readonly headers?: Readonly<Record<string, string>>; readonly name?: string }): Promise<Answer>;
}

const NAVIGATE = { "sec-fetch-dest": "document", "sec-fetch-mode": "navigate" };

function setEnv(name: string, value: string | undefined): void {
  if (value === undefined) Reflect.deleteProperty(process.env, name);
  else process.env[name] = value;
}

function write(file: string, text: string): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
}

function review(state: string, id: string, meta: Readonly<Record<string, unknown>>): void {
  write(path.join(state, "reviews", id, "meta.json"), JSON.stringify({ id, token: "tok_" + id, created_at: "2026-01-01T00:00:00.000Z", ...meta }));
}

async function serving(t: TestContext, state: string, sites: Sites, name: string, lines: string[]): Promise<World["ask"]> {
  const routes = createPageRoutes({ dir: state, sites, log: { serverLog: (line) => lines.push(line) }, printedPort: () => 1483 });
  const server = http.createServer((req, res) => {
    const host = req.headers["x-site"];
    try {
      routes.handle(req, res, typeof host === "string" ? host : name);
    } catch (error) {
      res.writeHead(500);
      res.end("threw " + (error instanceof Error ? error.message : String(error)));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  return (asked, options = {}) =>
    new Promise((resolve, reject) => {
      const headers = { ...options.headers, ...(options.name === undefined ? {} : { "x-site": options.name }) };
      http
        .request({ host: "127.0.0.1", port, method: options.method ?? "GET", path: asked, headers }, (res) => {
          let body = "";
          res.setEncoding("utf8");
          res.on("data", (chunk: string) => (body += chunk));
          res.on("end", () => {
            resolve({ status: res.statusCode ?? 0, headers: res.headers, body });
          });
        })
        .on("error", reject)
        .end();
    });
}

async function world(t: TestContext): Promise<World> {
  const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-page-routes-")));
  const before = { home: process.env["LAHE_HOME_DIR"], engine: process.env["LAHE_MARKDOWN_ENGINE"] };
  setEnv("LAHE_HOME_DIR", home);
  setEnv("LAHE_MARKDOWN_ENGINE", "marked");
  t.after(() => {
    deactivate(path.join(home, "state"));
    setEnv("LAHE_HOME_DIR", before.home);
    setEnv("LAHE_MARKDOWN_ENGINE", before.engine);
    fs.rmSync(home, { recursive: true, force: true });
  });
  const state = path.join(home, "state");
  const root = path.join(home, "docs");
  const far = path.join(home, "far");
  for (const folder of [state, root, far]) fs.mkdirSync(folder);
  write(path.join(root, "page.html"), "<html><body><p>page</p></body></html>");
  const sites = createSites({ dir: state });
  const { name } = sites.bind({ root, mode: "folder", entry: "page.html" });
  activate(state, { sites, pagesPort: 1483 });
  const lines: string[] = [];
  return { home, state, root, far, name, sites, lines, ask: await serving(t, state, sites, name, lines) };
}

function failing(t: TestContext, target: "statSync" | "readFileSync", file: string, code: string): void {
  const real = fs[target];
  t.mock.method(fs, target, (...args: Parameters<typeof real>) => {
    if (args[0] === file) throw Object.assign(new Error(code + ": made to fail"), { code });
    const out: unknown = Reflect.apply(real, fs, args);
    return out;
  });
}

test("a request's checks run in their order, and nothing is looked at before the ones ahead of it pass", async (t) => {
  const w = await world(t);
  let looked = 0;
  const real = fs.statSync;
  t.mock.method(fs, "statSync", (...args: Parameters<typeof fs.statSync>) => {
    if (String(args[0]).startsWith(w.root)) looked += 1;
    return Reflect.apply(real, fs, args);
  });
  const unknown = await w.ask("/x%2f", { method: "POST", name: "nobody" });
  assert.equal(unknown.status, 404);
  assert.match(unknown.body, /No document by that name/);
  assert.equal((await w.ask("/x%2f", { method: "POST" })).status, 405);
  assert.equal((await w.ask("http://other/x%2f")).status, 400);
  assert.equal((await w.ask("/a%2fb")).body, "not found\n");
  assert.equal((await w.ask("/x/.lahe-doc-style.css")).status, 200);
  assert.equal((await w.ask("/.lahe-source/0000000000000000/x.html")).status, 404);
  assert.equal(looked, 0, "none of those reached the served folder");
});

test("the state folder is refused, a missing file under a mount is a plain 404, and a missing page is 410", async (t) => {
  const w = await world(t);
  const wide = w.sites.bind({ root: w.home, mode: "folder", entry: "docs/page.html" });
  write(path.join(w.state, "secret.html"), "secret");
  assert.equal((await w.ask("/state/secret.html", { name: wide.name })).status, 404);
  const prefix = mountPrefix(w.far);
  w.sites.addMounts(w.name, { [prefix]: w.far });
  assert.equal((await w.ask(prefix + "none.html")).status, 404);
  const gone = await w.ask("/none.html");
  assert.equal(gone.status, 410);
  assert.equal(gone.headers["refresh"], "15");
  assert.match(gone.body, /This file is not there right now/);
  assert.equal((await w.ask("/none.png")).status, 404);
});

test("a page that vanishes between the look and the read is not there, and one that cannot be read is an error", async (t) => {
  const w = await world(t);
  const page = path.join(w.root, "page.html");
  const doc = write(path.join(w.root, "doc.md"), "# Doc\n");
  failing(t, "readFileSync", page, "ENOENT");
  assert.equal((await w.ask("/page.html")).status, 410);
  t.mock.restoreAll();
  for (const code of ["EACCES", "EIO"]) {
    failing(t, "readFileSync", page, code);
    const answer = await w.ask("/page.html");
    assert.deepEqual([answer.status, answer.body], [500, "could not read page.html\n"]);
    await w.ask("/page.html");
    t.mock.restoreAll();
  }
  assert.equal(w.lines.filter((line) => line.startsWith("pages: could not read " + page)).length, 2, "one line for each cause");
  failing(t, "readFileSync", doc, "EACCES");
  assert.equal((await w.ask("/doc.md")).body, "could not read doc.md\n");
  t.mock.restoreAll();
  failing(t, "statSync", page, "EACCES");
  assert.equal((await w.ask("/page.html")).status, 500);
});

test("a redirect is made from the registry and the file's path, never from the request", async (t) => {
  const w = await world(t);
  const other = write(path.join(w.far, "own.html"), "<html><body>own</body></html>");
  const own = w.sites.bind({ root: w.far, mode: "folder", entry: "own.html" });
  const prefix = mountPrefix(w.far);
  w.sites.addMounts(w.name, { [prefix]: w.far });
  w.sites.addMountFiles(w.name, [other]);
  review(w.state, "r_own", { target_path: other });
  const plain = await w.ask(prefix + "own.html", { headers: NAVIGATE });
  const loaded = await w.ask(prefix + "own.html?next=http://evil.example/#x", { headers: { ...NAVIGATE, host: "evil.example" } });
  const expected = "http://" + own.name + ".lahe.localhost:1483/own.html";
  assert.deepEqual([plain.status, plain.headers["location"]], [302, expected]);
  assert.deepEqual([loaded.status, loaded.headers["location"]], [302, expected]);
  assert.equal((await w.ask(prefix + "own.html")).status, 200, "only a page load is redirected");
});

function tagged(reviewId: string): string {
  assert.ok(isSafeId(reviewId));
  return "<html><body><p>own</p>\n" + scriptTag({ src: "/x.js", review: reviewId, token: "tok_secret" }) + "\n</body></html>";
}

test("a page shown read-only through a mount carries no review tag", async (t) => {
  const w = await world(t);
  const other = write(path.join(w.far, "own.html"), tagged("r_own"));
  w.sites.addMounts(w.name, { [mountPrefix(w.far)]: w.far });
  w.sites.addMountFiles(w.name, [other]);
  review(w.state, "r_own", { target_path: other });
  const shown = await w.ask(mountPrefix(w.far) + "own.html");
  assert.equal(shown.status, 200);
  assert.match(shown.body, /lahe-own-review-note/);
  assert.doesNotMatch(shown.body, /data-lahe-token|tok_secret/);
});

interface Gone {
  readonly state: string;
  readonly main: string;
  readonly name: string;
  readonly sites: Sites;
}

async function goneWorktree(w: World, stateLink: string): Promise<Gone> {
  const main = path.join(w.home, "repo");
  const worktree = path.join(w.home, "wt");
  const admin = path.join(main, ".git", "worktrees", "wt");
  write(path.join(main, "docs", "a.html"), tagged("r_copy"));
  write(path.join(worktree, "docs", "a.html"), "tree");
  write(path.join(worktree, ".git"), "gitdir: " + admin + "\n");
  write(path.join(admin, "gitdir"), path.join(worktree, ".git") + "\n");
  const sites = createSites({ dir: stateLink });
  const { name } = sites.bind({ root: path.join(worktree, "docs"), mode: "folder", entry: "a.html" });
  activate(stateLink, { sites, pagesPort: 1483 });
  fs.rmSync(worktree, { recursive: true });
  await nextTurn();
  return { state: stateLink, main, name, sites };
}

test("a copy of a gone file is shown read-only with no review tag", async (t) => {
  const w = await world(t);
  const gone = await goneWorktree(w, w.state);
  const ask = await serving(t, gone.state, gone.sites, gone.name, []);
  const shown = await ask("/a.html");
  assert.equal(shown.status, 200);
  assert.match(shown.body, /lahe-moved-note/);
  assert.doesNotMatch(shown.body, /data-lahe-token|tok_secret/);
});

test("a copy inside the state folder is refused, whatever the move rules answered", async (t) => {
  const w = await world(t);
  const real = path.join(w.home, "real-state");
  fs.mkdirSync(real);
  const link = path.join(w.home, "state-link");
  fs.symlinkSync(real, link);
  const gone = await goneWorktree(w, link);
  t.after(() => {
    deactivate(link);
  });
  fs.rmSync(link);
  fs.symlinkSync(gone.main, link);
  const ask = await serving(t, link, gone.sites, gone.name, []);
  assert.equal((await ask("/a.html")).status, 404);
});

test("a site list that cannot be written is the server's error, not a page that could not be drawn", async (t) => {
  const w = await world(t);
  write(path.join(w.far, "other.md"), "# Other\n");
  write(path.join(w.root, "doc.md"), "[other](../far/other.md)\n");
  const real = fs.appendFileSync;
  t.mock.method(fs, "appendFileSync", (...args: Parameters<typeof fs.appendFileSync>) => {
    if (String(args[0]).endsWith("sites.log")) throw Object.assign(new Error("ENOSPC: full"), { code: "ENOSPC" });
    real(...args);
  });
  const answer = await w.ask("/doc.md");
  assert.deepEqual([answer.status, answer.body], [500, "threw ENOSPC: full"]);
});

test("a later step of a request never answers ahead of an earlier one", async (t) => {
  const w = await world(t);
  const config = path.join(w.home, ".config");
  write(path.join(config, "gh", "hosts.yml"), "token");
  const secret = mountPrefix(config);
  const prefix = mountPrefix(w.far);
  w.sites.addMounts(w.name, { [prefix]: w.far, [secret]: config });
  assert.equal((await w.ask(secret + "gh/hosts.yml")).status, 404);
  const own = write(path.join(w.far, "own.html"), "<html></html>");
  review(w.state, "r_own", { target_path: own });
  assert.equal((await w.ask(prefix + "own.html", { headers: NAVIGATE })).status, 404, "unlisted before its own review");
  const refused = w.lines.filter((line) => line.startsWith("pages: refused"));
  assert.equal(refused.length, 2);
  assert.match(refused[0] ?? "", /hosts\.yml on .*: it is a secret path$/);
  assert.match(refused[1] ?? "", /own\.html on .*: no page on the site links to it$/);
  const wide = w.sites.bind({ root: w.home, mode: "folder", entry: "docs/page.html" });
  assert.equal((await w.ask("/state/none.html", { name: wide.name })).status, 404, "the state folder before not there");
});
