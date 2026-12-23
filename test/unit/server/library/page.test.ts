/*
 * read-when: Changing src/server/library/page.ts or page-style.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import crypto from "node:crypto";
import { test } from "node:test";
import { readAsset, renderPage, securityHeaders } from "../../../../src/server/library/page.ts";
import { LIBRARY_ICON_URI, LIBRARY_LINK, TAB_ICON_LINK } from "../../../../src/server/rendering/tab-icon.ts";

function inlineStyleHash(html: string): string {
  const styles = html.match(/<style>([\s\S]*?)<\/style>/g) ?? [];
  assert.equal(styles.length, 1, "the page has exactly one inline <style>");
  const body = styles.join("").replace(/^<style>/, "").replace(/<\/style>$/, "");
  return "'sha256-" + crypto.createHash("sha256").update(body, "utf8").digest("base64") + "'";
}

test("the content policy is default-src 'none' with self-only connect, image, font and style, and the inline style by hash", () => {
  const html = renderPage("tok_test");
  const policy = securityHeaders()["Content-Security-Policy"] ?? "";
  assert.equal(
    policy,
    [
      "default-src 'none'",
      "script-src 'self'",
      "connect-src 'self'",
      "img-src 'self' data:",
      "font-src 'self'",
      "style-src 'self' " + inlineStyleHash(html),
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'none'"
    ].join("; ")
  );
  assert.equal(policy.includes("unsafe-inline"), false);
  assert.equal(/style="/.test(html), false, "no style attribute, which a hash would not allow");
});

test("each call gives a new set of headers, with no framing and no opener", () => {
  const headers = securityHeaders();
  headers["X-Added"] = "1";
  assert.equal("X-Added" in securityHeaders(), false);
  assert.equal(headers["X-Frame-Options"], "DENY");
  assert.equal(headers["Cross-Origin-Opener-Policy"], "same-origin");
});

test("the Library page has its own tab icon, an inline SVG the content policy allows", () => {
  const html = renderPage("tok_test");
  assert.ok(html.includes(LIBRARY_LINK));
  assert.notEqual(LIBRARY_LINK, TAB_ICON_LINK);
  assert.match(securityHeaders()["Content-Security-Policy"] ?? "", /img-src 'self' data:/);
  assert.ok(html.indexOf(LIBRARY_LINK) < html.indexOf("</head>"));
});

test("the heading carries the Library's brandmark: the favicon's own image, decorative", () => {
  const heading = /<h1>([\s\S]*?)<\/h1>/.exec(renderPage("tok_test"))?.[1] ?? "";
  const image = /<img\b[^>]*>/.exec(heading)?.[0] ?? "";
  assert.ok(image.includes('src="' + LIBRARY_ICON_URI + '"'), "one source for the tab icon and the mark");
  assert.ok(LIBRARY_LINK.includes(LIBRARY_ICON_URI));
  assert.ok(image.includes('alt=""') && image.includes('aria-hidden="true"'));
  assert.match(heading, /Lahe Library\s*$/);
});

test("the token is escaped where it is written", () => {
  const html = renderPage('a"><b>&');
  assert.ok(html.includes('content="a&quot;&gt;&lt;b&gt;&amp;">'), html.slice(0, 400));
  assert.equal(html.includes('a"><b>'), false);
});

test("only an exact name of the fixed list is a file", () => {
  assert.equal(readAsset("lahe-library.js")?.contentType, "application/javascript; charset=utf-8");
  assert.equal(readAsset(".lahe-doc-style.css")?.contentType, "text/css; charset=utf-8");
  for (const name of ["constructor", "__proto__", "../page.ts", "../package.json", "%2e%2e/package.json", "dist/lahe-library.js", "", null, 1]) {
    assert.equal(readAsset(name), null, String(name));
  }
});
