/*
 * read-when: Changing src/server/sites/page-answers.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { DOC_STYLE_ASSET, FONT_ASSET_DIR, FONT_ASSETS, MERMAID_ASSET } from "../../../../src/server/rendering/doc-style.ts";
import { answersFor, createPackagedFiles, isPageLoad } from "../../../../src/server/sites/page-answers.ts";
import type { PageAnswers } from "../../../../src/server/sites/page-answers.ts";
import { LIBRARY_PATH } from "../../../../src/server/sites/served-tag.ts";

interface Answer {
  readonly status: number;
  readonly headers: http.IncomingHttpHeaders;
  readonly body: string;
}

async function serve(t: TestContext, run: (answers: PageAnswers, request: http.IncomingMessage) => void): Promise<(method?: string) => Promise<Answer>> {
  const server = http.createServer((req, res) => {
    run(answersFor(req, res), req);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  return (method = "GET") =>
    new Promise((resolve, reject) => {
      http
        .request({ host: "127.0.0.1", port, method, path: "/" }, (res) => {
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

const EVERY = {
  "cache-control": "no-store",
  "cross-origin-resource-policy": "same-origin",
  "content-security-policy": "frame-ancestors 'self'"
};

function holds(answer: Answer, expected: Readonly<Record<string, string>>): void {
  for (const [name, value] of Object.entries(expected)) assert.equal(answer.headers[name], value, name);
  assert.equal(answer.headers["access-control-allow-origin"], undefined);
}

function fileWith(name: string, text: string): string {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-answers-")), name);
  fs.writeFileSync(file, text);
  return file;
}

test("every kind of answer with a body carries every header, and no CORS header", async (t) => {
  const csv = fileWith("a.csv", "x,y\n");
  const odd = fileWith("a.zzz", "zz");
  const cases: readonly (readonly [(answers: PageAnswers) => void, number, string, number])[] = [
    [(a) => { a.text(405, "no\n"); }, 405, "text/plain; charset=utf-8", 3],
    [(a) => { a.html(410, "<p>é</p>"); }, 410, "text/html; charset=utf-8", 9],
    [(a) => { a.notFound(); }, 404, "text/plain; charset=utf-8", 10],
    [(a) => { a.file(csv, 4); }, 200, "text/plain; charset=utf-8", 4],
    [(a) => { a.file(odd, 2); }, 200, "application/octet-stream", 2]
  ];
  for (const [run, status, type, length] of cases) {
    const ask = await serve(t, run);
    const got = await ask();
    assert.equal(got.status, status);
    holds(got, { ...EVERY, "content-type": type, "x-content-type-options": "nosniff", "content-length": String(length) });
    const head = await ask("HEAD");
    assert.equal(head.body, "");
    holds(head, { ...EVERY, "content-type": type, "content-length": String(length) });
  }
});

test("a redirect has the same headers but for the type and nosniff, and an extra header is added", async (t) => {
  const moved = await (await serve(t, (a) => { a.redirect("http://x.lahe.localhost/y"); }))();
  assert.equal(moved.status, 302);
  holds(moved, { ...EVERY, location: "http://x.lahe.localhost/y", "content-length": "0" });
  assert.equal(moved.headers["content-type"], undefined);
  assert.equal(moved.headers["x-content-type-options"], undefined);
  const again = await (await serve(t, (a) => { a.text(503, "wait\n", { refresh: "15" }); }))();
  holds(again, { ...EVERY, refresh: "15" });
});

test("a file that cannot be opened throws before any answer is started", async (t) => {
  let thrown = "";
  const ask = await serve(t, (a) => {
    try {
      a.file(path.join(os.tmpdir(), "lahe-no-such-file-here"), 1);
    } catch (error) {
      thrown = error instanceof Error && "code" in error ? String(error.code) : "";
      a.notFound();
    }
  });
  assert.equal((await ask()).status, 404);
  assert.equal(thrown, "ENOENT");
});

test("a page load is a document being navigated to, both headers", () => {
  const asked = (headers: http.IncomingHttpHeaders): boolean => isPageLoad({ method: "GET", url: "/", headers });
  assert.equal(asked({ "sec-fetch-dest": "document", "sec-fetch-mode": "navigate" }), true);
  assert.equal(asked({ "sec-fetch-dest": "document" }), false);
  assert.equal(asked({ "sec-fetch-mode": "navigate" }), false);
  assert.equal(asked({ "sec-fetch-dest": "iframe", "sec-fetch-mode": "navigate" }), false);
});

test("Lahe's own files come from the clone, under any folder, and other paths are left alone", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-packaged-"));
  const packaged = createPackagedFiles({ dir, log: null });
  let taken = false;
  const ask = async (asked: string): Promise<Answer> => {
    const get = await serve(t, (answers) => {
      taken = packaged(answers, asked);
      if (!taken) answers.text(200, "served folder");
    });
    return get();
  };
  const font = FONT_ASSETS[0] ?? "";
  for (const asked of [LIBRARY_PATH, "/a/" + DOC_STYLE_ASSET, "/" + MERMAID_ASSET, "/x/" + FONT_ASSET_DIR + "/" + font]) {
    const got = await ask(asked);
    assert.equal(got.status, 200, asked);
    assert.equal(taken, true, asked);
    holds(got, EVERY);
  }
  assert.equal((await ask("/.lahe-styles/nobody/style.css")).status, 404);
  assert.equal(taken, true);
  assert.equal((await ask("/" + FONT_ASSET_DIR + "/other.woff2")).body, "served folder");
  assert.equal((await ask("/index.html")).body, "served folder");
});
