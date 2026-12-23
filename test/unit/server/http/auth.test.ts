/*
 * read-when: Changing src/server/http/auth.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { RequestHeaders, ReviewAuthConfig } from "../../../../src/contract/request-checks.ts";
import { CATALOG_ROUTES, ROUTES, SITE_ROUTES, SUMMARY_ROUTES } from "../../../../src/contract/routes.ts";
import type { RouteName } from "../../../../src/contract/routes.ts";
import { createAuth } from "../../../../src/server/http/auth.ts";
import type { AuthAnswer, AuthOptions, AuthRequest } from "../../../../src/server/http/auth.ts";
import { hmacHex, proofSignedString, sha256Hex } from "../../../../src/server/http/proof.ts";
import { LOG_NOTE_CAP, REFUSAL_REPEATS } from "../../../../src/server/store/helper-log.ts";

const REVIEW_TOKEN = "review-token-".padEnd(43, "r");
const LIBRARY_TOKEN = "library-token-".padEnd(64, "l");
const CLI_SECRET = "c".repeat(64);
const NONCE = "0123456789abcdef".repeat(2);
const HOST = "127.0.0.1:7000";
const PAGE_ORIGIN = "http://page.test";

const CONFIG: ReviewAuthConfig = { reviews: { r_one: { token: REVIEW_TOKEN, origins: [PAGE_ORIGIN] } } };

interface World {
  readonly lines: string[];
  readonly asked: (string | null | undefined)[];
  readonly auth: ReturnType<typeof createAuth>;
}

function world(extra: Partial<AuthOptions> = {}): World {
  const lines: string[] = [];
  const asked: (string | null | undefined)[] = [];
  const auth = createAuth({
    log: { helperLog: (line) => lines.push(line) },
    reviews: {
      ensureKnown: (review) => asked.push(review),
      configOf: () => CONFIG
    },
    catalog: { token: LIBRARY_TOKEN, port: 7000, pagesPort: 7001 },
    cliSecret: () => CLI_SECRET,
    ...extra
  });
  return { lines, asked, auth };
}

const GOOD_REVIEW: RequestHeaders = {
  host: HOST,
  "x-lahe-client": "layer",
  "content-type": "application/json",
  "x-lahe-token": REVIEW_TOKEN,
  origin: PAGE_ORIGIN
};

function append(headers: RequestHeaders, more: Partial<AuthRequest> = {}): AuthRequest {
  return { routeName: "events.append", headers, review: "r_one", method: "POST", path: "/lahe/v1/events", requestId: "q1", ...more };
}

function lineOf(answer: AuthAnswer): string | null {
  return answer.ok ? "passed" : answer.log;
}

test("a log and reviews are both required", () => {
  const reviews = { ensureKnown: () => undefined, configOf: () => null };
  const log = { helperLog: () => undefined };
  assert.throws(() => Reflect.apply(createAuth, undefined, [{ reviews }]), /createAuth: log is required/);
  assert.throws(() => Reflect.apply(createAuth, undefined, [{ log }]), /createAuth: reviews is required/);
});

const EVERY_ROUTE = [...ROUTES, ...CATALOG_ROUTES, ...SITE_ROUTES, ...SUMMARY_ROUTES];

test("every route has a block: with only a good Host, all but the open ones are refused", () => {
  const { auth } = world();
  const passed: RouteName[] = EVERY_ROUTE.filter((entry) => auth.check({ routeName: entry.name, headers: { host: HOST } }).ok).map(
    (entry) => entry.name
  );
  assert.deepEqual(passed, ["health", "library.get", "catalog.page"]);
});

test("a name that is no route is answered with nothing but a thrown error", () => {
  const { auth, lines, asked } = world();
  const ask = (request: AuthRequest) => auth.check(request);
  assert.throws(() => Reflect.apply(ask, undefined, [{ routeName: "nope", headers: { host: HOST } }]), /unknown route: nope/);
  assert.deepEqual([lines, asked], [[], []]);
});

test("a review route looks for its review before any check, and no other route looks", () => {
  const { auth, asked } = world();
  auth.check(append({ host: "evil.example" }, { review: "r_new" }));
  assert.deepEqual(asked, ["r_new"]);
  auth.check({ routeName: "site.bind", headers: { host: HOST }, review: "r_new" });
  auth.check({ routeName: "catalog.list", headers: { host: HOST }, review: "r_new" });
  auth.check({ routeName: "summary.read", headers: { host: HOST }, review: "r_new" });
  assert.deepEqual(asked, ["r_new"]);
});

test("a request wrong in every way names Host, and mending one at a time names the next", () => {
  const siteAsked: string[] = [];
  const { auth } = world({
    siteOriginAllowed: (review, origin) => {
      siteAsked.push(String(review) + " " + origin);
      return false;
    }
  });
  const headers: Record<string, string> = {
    host: "evil.example",
    "x-lahe-client": "catalog",
    "content-type": "text/plain",
    "x-lahe-token": "wrong",
    origin: "http://evil.example"
  };
  let review = "r_nope";
  const named = () => lineOf(auth.check(append(headers, { review })))?.replace("refused events.append: check ", "");
  assert.equal(named(), "host failed (evil.example)");
  headers["host"] = HOST;
  assert.equal(named(), "custom_header failed");
  headers["x-lahe-client"] = "layer";
  assert.equal(named(), "content_type failed (text/plain)");
  headers["content-type"] = "application/json";
  assert.equal(named(), "review_known failed (r_nope)");
  review = "r_one";
  assert.equal(named(), "token failed");
  assert.deepEqual(siteAsked, [], "the site rule is asked about nothing but a failed origin");
  headers["x-lahe-token"] = REVIEW_TOKEN;
  assert.equal(named(), "origin failed (http://evil.example)");
  assert.deepEqual(siteAsked, ["r_one http://evil.example"]);
  headers["origin"] = PAGE_ORIGIN;
  assert.equal(named(), "passed");
  assert.equal(siteAsked.length, 1);
});

test("a site's origin passes only when every other check has, and only when the site rule says yes", () => {
  const site = "http://site.lahe.localhost:1483";
  const { auth, lines } = world({ siteOriginAllowed: (review, origin) => review === "r_one" && origin === site });
  assert.deepEqual(auth.check(append({ ...GOOD_REVIEW, origin: site })), { ok: true, review: "r_one", origin: site });
  assert.deepEqual(lines, []);
  assert.equal(auth.check(append({ ...GOOD_REVIEW, origin: site, "x-lahe-token": "wrong" })).ok, false);
  assert.equal(auth.check(append({ ...GOOD_REVIEW, origin: "http://other.lahe.localhost:1483" })).ok, false);
  assert.equal(auth.check(append({ ...GOOD_REVIEW, origin: undefined })).ok, false, "no header is not a site");
  assert.equal(auth.check(append({ ...GOOD_REVIEW, origin: [site, site] })).ok, false);
  assert.equal(world().auth.check(append({ ...GOOD_REVIEW, origin: site })).ok, false, "with no site rule");
});

test("a route with no credential gets the Host check only", () => {
  const { auth } = world();
  assert.equal(auth.check({ routeName: "health", headers: { host: HOST, origin: "http://evil.example" } }).ok, true);
  assert.equal(auth.check({ routeName: "health", headers: { host: "evil.example" } }).ok, false);
});

test("a refusal carries the check, its code, its sentence and the status", () => {
  const { auth } = world();
  assert.deepEqual(auth.check(append({ ...GOOD_REVIEW, "x-lahe-token": "wrong" })), {
    ok: false,
    check: "token",
    code: "PROTO_UNAUTHORIZED",
    log: "refused events.append: check token failed",
    status: 401
  });
});

test("a refusal writes one line naming the check and who asked", () => {
  const { auth, lines } = world();
  auth.check(append({ ...GOOD_REVIEW, "x-lahe-token": "wrong" }));
  auth.check({ routeName: "site.bind", headers: { host: HOST, origin: "" } });
  auth.check({ routeName: "site.bind", headers: { host: HOST }, requestId: null, path: "" });
  assert.deepEqual(lines, [
    'refused events.append: check token failed [request "q1", "POST /lahe/v1/events", origin "http://page.test"]',
    'refused site.bind: check origin failed [request "-", "- site.bind", origin "none"]',
    'refused site.bind: check custom_header failed [request "-", "- site.bind", origin "none"]'
  ]);
});

test("what a request brings is quoted and cut at 200 before it joins the line", () => {
  const { auth, lines } = world();
  const forged = '/x\n2026-01-01T00:00:00Z refused "nothing"';
  auth.check(append({ host: "evil.example", origin: "o".repeat(500) }, { path: forged, requestId: "i".repeat(500), method: "GET" }));
  assert.equal(lines.length, 1);
  assert.equal(
    lines[0],
    "refused events.append: check host failed (evil.example) [request " +
      JSON.stringify("i".repeat(200)) +
      ", " +
      JSON.stringify("GET " + forged) +
      ", origin " +
      JSON.stringify("o".repeat(200)) +
      "]"
  );
  assert.equal(lines[0].includes("\n"), false);
  auth.check(append({ host: "evil.example" }, { path: "p".repeat(500) }));
  assert.ok(lines[1]?.includes(', "POST ' + "p".repeat(195) + '", '));
});

function badRead(pathName: string, headers: RequestHeaders = {}): AuthRequest {
  return {
    routeName: "review.read",
    review: "r_nope",
    method: "GET",
    path: pathName,
    requestId: Math.random().toString(16).slice(2),
    headers: { host: HOST, "x-lahe-client": "layer", "x-lahe-token": "x", origin: "http://evil.example", ...headers }
  };
}

test("an identical refusal is logged REFUSAL_REPEATS times, then not again", () => {
  const { auth, lines } = world();
  for (let i = 0; i < REFUSAL_REPEATS + 4; i += 1) assert.equal(auth.check(badRead("/review")).ok, false);
  assert.equal(lines.length, REFUSAL_REPEATS);
  assert.equal(REFUSAL_REPEATS, 8);
});

test("new refusals stop being logged at the cap, with one line saying so", () => {
  const { auth, lines } = world();
  for (let i = 0; i < LOG_NOTE_CAP + 40; i += 1) auth.check(badRead("/review?n=" + String(i)));
  assert.equal(lines.filter((line) => line.startsWith("refused")).length, LOG_NOTE_CAP);
  assert.equal(lines.filter((line) => line === "further refusals are not logged until the helper restarts").length, 1);
  assert.equal(lines.length, LOG_NOTE_CAP + 1);
});

test("two refusals of one check that differ in their headers each get a line", () => {
  const { auth, lines } = world();
  for (let time = 0; time < 9; time += 1) auth.check(badRead("/review"));
  assert.equal(lines.length, 8);
  auth.check(badRead("/review", { "x-lahe-token": undefined }));
  assert.equal(lines.length, 9);
});

test("a refusal that is no wire check is named by route or path, code and detail", () => {
  const { auth, lines } = world();
  assert.deepEqual(auth.refuse({ routeName: "summary.open", requestId: "q9" }, "BODY_TOO_LARGE", "over 4096 bytes"), {
    ok: false,
    check: null,
    code: "BODY_TOO_LARGE",
    status: 500,
    log: null
  });
  assert.equal(auth.refuse({ path: "/x" }, "PROTO_BAD_REQUEST", 'a "b"\nc').status, 400);
  auth.refuse({}, "PROTO_BAD_REQUEST");
  assert.deepEqual(lines, [
    'refused "summary.open": BODY_TOO_LARGE ("over 4096 bytes") [request "q9"]',
    'refused "/x": PROTO_BAD_REQUEST ("a \\"b\\"\\nc") [request "-"]',
    'refused "-": PROTO_BAD_REQUEST [request "-"]'
  ]);
});

test("an address is known when the review lists it or the site rule says yes", () => {
  const site = "http://site.lahe.localhost:1483";
  const { auth } = world({ siteOriginAllowed: (review, origin) => review === "r_one" && origin === site });
  assert.equal(auth.addressKnown("r_one", PAGE_ORIGIN), true);
  assert.equal(auth.addressKnown("r_one", site), true);
  assert.equal(auth.addressKnown("r_one", "http://evil.example"), false);
  assert.equal(auth.addressKnown("r_nope", PAGE_ORIGIN), false);
  assert.equal(world().auth.addressKnown("r_one", site), false);
});

test("the Library's name is exact, the loopback names are not", () => {
  const { auth } = world();
  const page = (host: string) => auth.check({ routeName: "catalog.page", headers: { host } }).ok;
  assert.equal(page("LIBRARY.lahe.localhost"), false);
  assert.equal(page("library.lahe.localhost"), true);
  assert.equal(page("LOCALHOST:7000"), true);
});

test("with no Library and no secret, those routes are refused", () => {
  const { auth } = world({ catalog: undefined, cliSecret: undefined });
  assert.equal(auth.check({ routeName: "catalog.page", headers: { host: HOST } }).ok, false);
  const bound = auth.check({
    routeName: "site.bind",
    headers: { host: HOST, "x-lahe-client": "cli", "content-type": "application/json", "x-lahe-cli-secret": "" }
  });
  assert.equal(lineOf(bound), "refused site.bind: check token failed");
});

function signed(ts: number, nonce = NONCE): AuthRequest {
  const target = "/lahe/v1/summary?v=1";
  return {
    routeName: "summary.read",
    method: "GET",
    target,
    headers: {
      host: HOST,
      "x-lahe-proof-ts": String(ts),
      "x-lahe-proof-nonce": nonce,
      "x-lahe-proof": hmacHex(CLI_SECRET, proofSignedString("GET", target, String(ts), nonce, sha256Hex("")))
    }
  };
}

test("a signed request is taken once, and none signed before this start", () => {
  let now = 1000000;
  const { auth } = world({ now: () => now });
  assert.equal(lineOf(auth.check(signed(999999))), "refused summary.read: check proof failed (signed before the helper started)");
  now = 1000500;
  assert.equal(auth.check(signed(1000000)).ok, true);
  assert.equal(lineOf(auth.check(signed(1000000))), "refused summary.read: check proof failed (a nonce already used)");
});

test("no line and no answer holds a token, the secret, a proof or a nonce", () => {
  const { auth, lines } = world({ now: () => 1000000 });
  const good = signed(1000000);
  const proof = String(good.headers["x-lahe-proof"]);
  const everything: RequestHeaders = {
    ...good.headers,
    "x-lahe-token": REVIEW_TOKEN,
    "x-lahe-cli-secret": CLI_SECRET,
    "content-type": "text/plain"
  };
  const answers: AuthAnswer[] = [];
  const headerSets: RequestHeaders[] = [
    everything,
    { ...everything, host: "evil.example" },
    { ...everything, "content-type": "application/json", "x-lahe-client": "layer" },
    { ...everything, "content-type": "application/json", "x-lahe-client": "cli", "x-lahe-cli-secret": CLI_SECRET.slice(1) },
    { ...everything, "content-type": "application/json", "x-lahe-client": "catalog", "sec-fetch-site": "same-origin", "x-lahe-token": LIBRARY_TOKEN.slice(1) },
    { ...good.headers, "x-lahe-proof": proof.replace(/.$/, proof.endsWith("0") ? "1" : "0") },
    { ...good.headers, "x-lahe-cli-secret": CLI_SECRET }
  ];
  for (const entry of EVERY_ROUTE) {
    for (const headers of headerSets) {
      answers.push(auth.check({ routeName: entry.name, headers, review: "r_one", method: "GET", path: "/p", target: "/p" }));
    }
  }
  assert.equal(auth.check(good).ok, true);
  answers.push(auth.check(good));
  assert.ok(lines.length > 40);
  const written = lines.join("\n") + JSON.stringify(answers);
  for (const secret of [REVIEW_TOKEN, LIBRARY_TOKEN, CLI_SECRET, proof, NONCE, REVIEW_TOKEN.slice(1), LIBRARY_TOKEN.slice(1)]) {
    assert.equal(written.includes(secret), false, secret);
  }
});

function write(headers: RequestHeaders): AuthRequest {
  return { routeName: "review.write", headers, review: "r_one", method: "POST", path: "/lahe/v1/review", requestId: "q1" };
}

test("review.write is for commands: whatever a browser says of itself, it is refused", () => {
  const { auth, lines } = world();
  assert.equal(auth.check(write(GOOD_REVIEW)).ok, true);
  for (const site of ["same-origin", "same-site", "cross-site", "none", ""]) {
    const answer = auth.check(write({ ...GOOD_REVIEW, "sec-fetch-site": site }));
    assert.equal(answer.ok, false, site);
    assert.deepEqual([answer.status, answer.code, answer.check], [403, "PROTO_CROSS_SITE", "sec_fetch_site"]);
  }
  assert.ok(lines.some((line) => line.includes("refused review.write: check sec_fetch_site failed")));
});

test("review.write: every other check comes first, and the site's own address does not pass a browser either", () => {
  const { auth } = world({ siteOriginAllowed: () => true });
  const browser = { ...GOOD_REVIEW, "sec-fetch-site": "cross-site" };
  const wrongToken = auth.check(write({ ...browser, "x-lahe-token": "wrong" }));
  assert.equal(wrongToken.ok ? "passed" : wrongToken.code, "PROTO_UNAUTHORIZED");
  const onASite = { ...browser, origin: "http://a.lahe.localhost:7001" };
  const refused = auth.check(write(onASite));
  assert.equal(refused.ok ? "passed" : refused.code, "PROTO_CROSS_SITE");
});

test("only review.write refuses a browser: a page still posts and polls", () => {
  const { auth } = world();
  const browser = { ...GOOD_REVIEW, "sec-fetch-site": "cross-site" };
  assert.equal(auth.check(append(browser)).ok, true);
  assert.equal(auth.check({ routeName: "review.read", headers: browser, review: "r_one", method: "GET" }).ok, true);
});
