/*
 * read-when: Changing src/server/rendering/style-check.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { checkMetadata, checkStylesheet, checkStylesheetBytes, clean, LIMITS } from "../../../../src/server/rendering/style-check.ts";
import type { Verdict } from "../../../../src/server/rendering/style-check.ts";

const FIXTURES = path.join(import.meta.dirname, "..", "..", "..", "fixtures", "styles");
const FONTS = ["sample-face.woff2"];

function assertRefused(result: { readonly ok: boolean; readonly reason?: string }, pattern: RegExp, label?: string): void {
  assert.equal(result.ok, false, (label ?? "") + " should be refused");
  assert.match(result.reason ?? "", pattern, label);
}

function sheet(css: string, fonts: readonly string[] = FONTS): Verdict {
  return checkStylesheet(css, { fonts });
}

function sheetBytes(bytes: Uint8Array, fonts: readonly string[] = FONTS): Verdict {
  return checkStylesheetBytes(bytes, { fonts });
}

const EVIL = "@import url(https://evil.example/x.css);\nbody{color:red}\n";

test("the fixture's own stylesheet passes", () => {
  const css = fs.readFileSync(path.join(FIXTURES, "sample", "style.css"), "utf8");
  assert.deepEqual(sheet(css), { ok: true });
});

test("a font url in each allowed spelling passes when the folder has the file", () => {
  for (const css of [
    '@font-face{src:url("./fonts/sample-face.woff2") format("woff2")}',
    "@font-face{src:url('fonts/sample-face.woff2')}",
    "@font-face{src:url(./fonts/sample-face.woff2)}",
    "@font-face{src:url(  fonts/sample-face.woff2  )}",
    '@font-face{src:URL("./fonts/sample-face.woff2")}'
  ]) {
    assert.deepEqual(sheet(css), { ok: true }, css);
  }
});

test("V3: a custom property string continued over lines with a backslash passes", () => {
  const css = ':root{--families:"one: first \\\n    | two: second \\\n    | three";}\nbody{color:red}';
  assert.deepEqual(sheet(css), { ok: true });
});

test("V3: a data: SVG whose markup names an http:// namespace passes", () => {
  const css = ":root{--tile:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24'%3E%3Cpath d='M24 .5H.5V24' fill='none' stroke='white'/%3E%3C/svg%3E\");}";
  assert.deepEqual(sheet(css), { ok: true });
});

test("an escape inside a string passes: it is data, never a fetch", () => {
  assert.deepEqual(sheet('h2::before{content:"\\00A7\\00A0" counter(entry)}'), { ok: true });
});

test("comments may say anything, including url(), @import and a backslash", () => {
  const css = "/* url(\"https://example.com/x.css\") @import \"a.css\"; \\ image-set(\"x\") */ body{color:red}";
  assert.deepEqual(sheet(css), { ok: true });
});

test("allowed data: types pass: svg, png and woff2", () => {
  for (const css of [
    "a{background:url(data:image/png;base64,iVBORw0KGgo=)}",
    "@font-face{src:url(\"data:font/woff2;base64,d09GMgABAAAAAA==\")}",
    "a{background:url(\"data:image/svg+xml;charset=utf-8,%3Csvg%3E%3C/svg%3E\")}"
  ]) {
    assert.deepEqual(sheet(css), { ok: true }, css);
  }
});

test("a name that merely contains url or src is not those functions", () => {
  assert.deepEqual(sheet("a{--myurl:1; background:my-url-thing; x:srcset}"), { ok: true });
  assert.deepEqual(sheet("@font-face{src: local(\"Arial\")}"), { ok: true }, "src: is a descriptor, not src()");
});

test("V2: @import is refused, in any case", () => {
  assertRefused(sheet('@import "other.css";'), /@import/i, "@import");
  assertRefused(sheet('@IMPORT url("fonts/sample-face.woff2");'), /@import/i, "@IMPORT");
  assertRefused(sheet("@-webkit-import 'x';"), /@import/i, "a prefixed @import");
});

test("V2: an http url() is refused, in any case", () => {
  assertRefused(sheet('a{background:url("http://example.com/x.png")}'), /url\(/i, "http url");
  assertRefused(sheet("a{background:URL(https://example.com/x.png)}"), /url\(/i, "URL()");
  assertRefused(sheet("a{background:url(//example.com/x.png)}"), /url\(/i, "protocol-relative");
  assertRefused(sheet("a{background:url(/x.png)}"), /url\(/i, "root-relative");
  assertRefused(sheet("a{background:url(../x.png)}"), /url\(/i, "above the folder");
  assertRefused(sheet('a{background:url("fonts/../../x.woff2")}'), /url\(/i, "traversal through fonts");
});

test("V2: a string broken by a newline does not hide a url() after it", () => {
  const css = 'a{content:"broken\n; background:url(http://example.com/x) ;"}';
  assertRefused(sheet(css), /url\(/i);
});

test("V2: /* inside a string does not open a comment that hides a url()", () => {
  const css = 'a{content:"/*"; background:url(http://example.com/x); --b:"*/"}';
  assertRefused(sheet(css), /url\(/i);
});

test("V2: a backslash escape outside a string is refused", () => {
  assertRefused(sheet("a{background:u\\72l(http://example.com/x)}"), /backslash/i, "escaped url");
  assertRefused(sheet("a{color:red}\\"), /backslash/i, "a lone backslash");
});

test("V2: every function that fetches by string is refused", () => {
  for (const fn of ["image-set", "-webkit-image-set", "image", "cross-fade", "src", "element", "IMAGE-SET"]) {
    assertRefused(sheet("a{background:" + fn + '("x.png" 1x)}'), /fetch|not allowed/i, fn);
  }
});

test("V2: a data: type outside the three allowed is refused", () => {
  assertRefused(sheet("a{background:url(data:text/html,<p>hi</p>)}"), /data:/i, "text/html");
  assertRefused(sheet('a{background:url("data:image/jpeg;base64,AAAA")}'), /data:/i, "jpeg");
  assertRefused(sheet('a{background:url("data:image/svg+xml;foo=bar,%3Csvg/%3E")}'), /data:/i, "an unknown parameter");
});

test("V2: a data: SVG holding href, url( or @import is refused, percent-encoded or base64", () => {
  const withHref = "%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3Cimage href='http://example.com/x.png'/%3E%3C/svg%3E";
  assertRefused(sheet('a{background:url("data:image/svg+xml,' + withHref + '")}'), /href/i, "href");
  const encodedHref = "%3Csvg%3E%3Cuse %68ref='http://example.com/#a'/%3E%3C/svg%3E";
  assertRefused(sheet('a{background:url("data:image/svg+xml,' + encodedHref + '")}'), /href/i, "percent-encoded href");
  const withUrl = "%3Csvg%3E%3Crect fill='url(http://example.com/p)'/%3E%3C/svg%3E";
  assertRefused(sheet('a{mask:url("data:image/svg+xml,' + withUrl + '")}'), /url\(/i, "url(");
  const withImport = "%3Csvg%3E%3Cstyle%3E@IMPORT 'http://example.com/x.css';%3C/style%3E%3C/svg%3E";
  assertRefused(sheet('a{mask:url("data:image/svg+xml,' + withImport + '")}'), /@import/i, "@import");
  const b64 = Buffer.from("<svg><image href='http://example.com/x.png'/></svg>").toString("base64");
  assertRefused(sheet('a{mask:url("data:image/svg+xml;base64,' + b64 + '")}'), /href/i, "base64 href");
});

test("a data: SVG that spells a fetch through an XML entity or a CSS escape is refused", () => {
  const entity = "%3Csvg%3E%3Crect fill='u%26%23114;l(http://example.com/p)'/%3E%3C/svg%3E";
  assertRefused(sheet('a{mask:url("data:image/svg+xml,' + entity + '")}'), /entity|&/i, "entity");
  const escaped = "%3Csvg%3E%3Cstyle%3Erect{fill:u%5C72l(http://example.com/p)}%3C/style%3E%3C/svg%3E";
  assertRefused(sheet('a{mask:url("data:image/svg+xml,' + escaped + '")}'), /backslash/i, "css escape");
});

test("an escape inside a url() argument is refused, quoted or not", () => {
  assertRefused(sheet('a{background:url("\\68ttp://example.com/x")}'), /backslash|escape/i, "quoted");
  assertRefused(sheet('@font-face{src:url("./fonts/sample-face\\2ewoff2")}'), /backslash|escape/i, "in a font name");
});

test("a url() with anything after its string, or a malformed unquoted url, is refused", () => {
  assertRefused(sheet('a{background:url("fonts/sample-face.woff2" x)}'), /url\(/i, "a modifier");
  assertRefused(sheet("a{background:url(fonts/sample-face.woff2 x)}"), /url\(/i, "space inside");
  assertRefused(sheet("a{background:url(fonts/sam'ple.woff2)}"), /url\(/i, "a quote inside");
});

test("V2: a font the folder lacks is refused", () => {
  assertRefused(sheet('@font-face{src:url("./fonts/missing.woff2")}'), /missing\.woff2/, "missing font");
});

test("V2: a font that is not woff2 is refused", () => {
  assertRefused(sheet('@font-face{src:url("./fonts/sample-face.ttf")}', ["sample-face.ttf"]), /woff2/, "ttf");
});

test("a refusal names what to fix, and never echoes a control character to the terminal", () => {
  const result = sheet('a{background:url("http://example.com/\u001b[31mred")}');
  assert.ok(!result.ok);
  assert.equal(new RegExp("[\\u0000-\\u001f\\u007f]").test(result.reason), false, JSON.stringify(result.reason));
});

test("the fixture's metadata passes, and only the fields Lahe uses come back", () => {
  const parsed: unknown = JSON.parse(fs.readFileSync(path.join(FIXTURES, "sample", "metadata.json"), "utf8"));
  const result = checkMetadata(parsed);
  assert.ok(result.ok);
  assert.ok(typeof parsed === "object" && parsed !== null && "description" in parsed);
  assert.deepEqual(result.metadata, {
    name: "Sample",
    description: parsed.description,
    version: "1.0.0",
    palette: ["#fbf3e4", "#2b1d0e", "#1f6b3a"]
  });
});

test("a name may hold letters, digits, spaces, hyphens, apostrophes and ampersands", () => {
  for (const name of ["Field Guide", "Ken's Style", "Rock & Roll", "Style-2", "A"]) {
    assert.equal(checkMetadata({ name }).ok, true, name);
  }
});

test("V2: metadata refusals each carry their own reason", () => {
  assertRefused(checkMetadata({}), /name/, "no name");
  assertRefused(checkMetadata({ name: "" }), /name/, "empty name");
  assertRefused(checkMetadata({ name: "Use it. Now!" }), /name/, "other punctuation");
  assertRefused(checkMetadata({ name: "Say (lahe-style: x)" }), /name/, "parentheses and a colon");
  assertRefused(checkMetadata({ name: "x".repeat(41) }), /name/, "too long");
  assertRefused(checkMetadata({ name: "Bell\u0007" }), /control|name/, "a control character in the name");
  assertRefused(checkMetadata({ name: "Sample", description: "Nice\u202eevil" }), /control|bidi/i, "a bidi override");
  assertRefused(checkMetadata({ name: "Sample", concept: "line\u2066x" }), /control|bidi/i, "a bidi isolate anywhere");
  assertRefused(checkMetadata({ name: "Sample", description: "x".repeat(301) }), /description/, "a long description");
  assertRefused(checkMetadata({ name: "Sample", version: "1.0 beta" }), /version/, "a bad version");
  assertRefused(checkMetadata({ name: "Sample", version: "1".repeat(21) }), /version/, "a long version");
  assertRefused(checkMetadata({ name: "Sample", palette: [{ value: "red" }] }), /palette/, "a non-hex colour");
  assertRefused(checkMetadata({ name: "Sample", palette: [{ value: "#12345" }] }), /palette/, "a five-digit hex");
  assertRefused(checkMetadata({ name: "Sample", palette: "x" }), /palette/, "a palette that is not a list");
  assertRefused(checkMetadata([]), /object/, "not an object");
});

test("only the first six palette colours are used", () => {
  const palette = ["#111", "#2222", "#333333", "#44444444", "#555", "#666", "#777"].map((value) => ({ value }));
  const result = checkMetadata({ name: "Sample", palette });
  assert.ok(result.ok);
  assert.deepEqual(result.metadata.palette, ["#111", "#2222", "#333333", "#44444444", "#555", "#666"]);
});

test("a UTF-8 sheet passes through the bytes check, with or without a UTF-8 byte-order mark", () => {
  assert.deepEqual(sheetBytes(Buffer.from("body{color:red}")), { ok: true });
  assert.deepEqual(sheetBytes(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("body{color:red}")])), { ok: true });
  assert.deepEqual(sheetBytes(fs.readFileSync(path.join(FIXTURES, "sample", "style.css"))), { ok: true });
});

test("a UTF-16LE sheet holding @import, with its FF FE mark, is refused", () => {
  const bytes = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(EVIL, "utf16le")]);
  assertRefused(sheetBytes(bytes), /UTF-16|byte-order/i, "UTF-16LE");
});

test("a UTF-16BE sheet, with its FE FF mark, is refused", () => {
  const le = Buffer.from(EVIL, "utf16le");
  const be = Buffer.from(le).swap16();
  assertRefused(sheetBytes(Buffer.concat([Buffer.from([0xfe, 0xff]), be])), /UTF-16|byte-order/i, "UTF-16BE");
});

test("a UTF-16 mark with harmless-looking content is still refused", () => {
  assertRefused(sheetBytes(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("a")])), /UTF-16|byte-order/i);
});

test("a NUL byte anywhere is refused", () => {
  assertRefused(sheetBytes(Buffer.from("body{color:red}\u0000")), /NUL/, "trailing NUL");
  assertRefused(sheetBytes(Buffer.from(EVIL, "utf16le")), /NUL/, "UTF-16 with no mark");
});

test("bytes that are not valid UTF-8 are refused", () => {
  assertRefused(sheetBytes(Buffer.from([0x62, 0x6f, 0x64, 0x79, 0xc3, 0x28])), /UTF-8/, "a broken sequence");
  assertRefused(sheetBytes(Buffer.from([0x61, 0xff, 0x62])), /UTF-8/, "a lone 0xFF");
});

test("@charset other than utf-8 is refused; utf-8 in any case passes", () => {
  assert.deepEqual(sheetBytes(Buffer.from("@charset \"utf-8\";\nbody{color:red}")), { ok: true });
  assert.deepEqual(sheetBytes(Buffer.from("@charset \"UTF-8\";\nbody{color:red}")), { ok: true });
  assertRefused(sheetBytes(Buffer.from("@charset \"utf-16\";\nbody{color:red}")), /@charset/, "utf-16");
  assertRefused(sheetBytes(Buffer.from("@charset \"iso-2022-jp\";\nbody{color:red}")), /@charset/, "iso-2022-jp");
  assertRefused(sheetBytes(Buffer.from("@CHARSET \"windows-1252\";")), /@charset/, "upper case");
  assertRefused(sheetBytes(Buffer.from("@charset utf-16;")), /@charset/, "unquoted");
});

test("a base64 data: SVG with a NUL or a UTF-16 mark is refused", () => {
  const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("<svg><image href='https://evil.example/x'/></svg>", "utf16le")]);
  assertRefused(sheet('a{mask:url("data:image/svg+xml;base64,' + utf16.toString("base64") + '")}'), /UTF-16|byte-order|NUL/i, "UTF-16 SVG");
  const nul = Buffer.from("<svg>\u0000</svg>");
  assertRefused(sheet('a{mask:url("data:image/svg+xml;base64,' + nul.toString("base64") + '")}'), /NUL/, "NUL in SVG");
  assertRefused(sheet('a{mask:url("data:image/svg+xml,%3Csvg%3E%00%3C/svg%3E")}'), /NUL/, "percent-encoded NUL");
});

test("tab, CR and LF are stripped from the whole value before the check", () => {
  const tabbed = "%3Csvg%3E%3Cimage h\tr\tef='https://evil.example/x'/%3E%3C/svg%3E";
  assertRefused(sheet('a{mask:url("data:image/svg+xml,' + tabbed + '")}'), /href/i, "href split by tabs");
  assertRefused(sheet('a{mask:url("da\tta:text/html,x")}'), /data:/i, "a tab inside data:");
});

test("the payload is base64 only when the header ends in ;base64", () => {
  const plain = "%3Csvg%3E%3Cimage href='https://evil.example/x'/%3E%3C/svg%3E";
  assertRefused(sheet('a{mask:url("data:image/svg+xml;base64;charset=utf-8,' + plain + '")}'), /href|parameter/i, "base64 not last");
});

test("percent-decoding comes before base64-decoding", () => {
  const b64 = Buffer.from("<svg><image href='https://evil.example/x'/></svg>").toString("base64");
  const encoded = b64.replace(/[A-Za-z]/g, (c) => "%" + c.charCodeAt(0).toString(16));
  assertRefused(sheet('a{mask:url("data:image/svg+xml;base64,' + encoded + '")}'), /href/i, "percent-encoded base64");
});

test("a decoded SVG may not hold src=, foreignObject, style, image-set, image( or src(", () => {
  for (const [markup, label] of [
    ["<svg><x src='https://evil.example/x'/></svg>", "src="],
    ["<svg><x SRC = 'https://evil.example/x'/></svg>", "SRC ="],
    ["<svg><foreignObject><p>x</p></foreignObject></svg>", "foreignObject"],
    ["<svg><style>rect{fill:red}</style></svg>", "style"],
    ["<svg><rect style='fill:image-set(x 1x)'/></svg>", "image-set"],
    ["<svg><rect style='fill:image(x)'/></svg>", "image("],
    ["<svg><rect style='fill:src(x)'/></svg>", "src("]
  ] as const) {
    const encoded = encodeURIComponent(markup);
    assertRefused(sheet('a{mask:url("data:image/svg+xml,' + encoded + '")}'), /SVG/, label);
  }
});

test("clean replaces control and bidirectional characters and cuts long text", () => {
  assert.equal(clean("a\u0001b\u007fc\u009fd\u202ee\u2066f"), "a?b?c?d?e?f");
  assert.equal(clean("x".repeat(80)), "x".repeat(80));
  assert.equal(clean("x".repeat(81)), "x".repeat(77) + "...");
  assert.equal(clean(7), "7");
});

test("an SVG payload is percent-decoded byte by byte, whatever surrounds the escapes", () => {
  const svg = (payload: string): Verdict => sheet('a{mask:url("data:image/svg+xml,' + payload + '")}');
  assert.deepEqual(svg("%3Csvg%3E\u00e9\u20ac\ud83d\ude00%3C/svg%3E"), { ok: true }, "two, three and four byte characters");
  assert.deepEqual(svg("%3Csvg%3E\ud800x%3C/svg%3E"), { ok: true }, "a lone half of a pair");
  assert.deepEqual(svg("%3Csvg%3E100%\u00e9 %4 %%3C/svg%3E"), { ok: true }, "broken and cut-short escapes stay as written");
  assertRefused(svg("\u00e9\ud83d\ude00%3Cimage %68Ref='x'/%3E"), /href/);
  assert.deepEqual(svg("%3Csvg%3E%%36%38ref%3C/svg%3E"), { ok: true }, "one pass only");
});

test("the limits are the ones a style folder is told", () => {
  assert.deepEqual(LIMITS, {
    sheetBytes: 1024 * 1024,
    metadataBytes: 64 * 1024,
    fontBytes: 2 * 1024 * 1024,
    fontCount: 16,
    readerBytes: 1024 * 1024
  });
});

test("the style sources spell their bidi characters as escapes", () => {
  const src = path.join(import.meta.dirname, "..", "..", "..", "..", "src");
  const files = ["server/rendering/style-check.ts", "server/rendering/style-files.ts", "server/rendering/style-install.ts", "server/rendering/styles.ts", "contract/style-rules.ts"];
  for (const file of files) {
    assert.equal(/[\u202a-\u202e\u2066-\u2069]/.test(fs.readFileSync(path.join(src, file), "utf8")), false, file);
  }
});
