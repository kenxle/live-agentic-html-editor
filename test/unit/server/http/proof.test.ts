/*
 * read-when: Changing src/server/http/proof.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { HEADER } from "../../../../src/contract/headers.ts";
import { isJsonObject } from "../../../../src/contract/json-object.ts";
import type { HeaderValue } from "../../../../src/contract/request-checks.ts";
import {
  checkProofRequest,
  createNonceCache,
  hmacHex,
  proofSignedString,
  replyProof,
  replySignedString,
  sha256Hex
} from "../../../../src/server/http/proof.ts";
import type { ProofRequest } from "../../../../src/server/http/proof.ts";

const VECTOR_FILE = path.join(import.meta.dirname, "../../../fixtures/menubar/proof_vectors.json");

interface Vector {
  readonly name: string;
  readonly nonce: string;
  readonly body: string;
  readonly body_sha256: string;
  readonly signed_string: string;
  readonly proof: string;
  readonly headers: Record<string, string>;
}
interface RequestVector extends Vector {
  readonly method: string;
  readonly path: string;
  readonly ts: string;
}
interface ReplyVector extends Vector {
  readonly status: number;
}
interface Vectors {
  readonly secret: string;
  readonly requests: readonly RequestVector[];
  readonly replies: readonly ReplyVector[];
}

function isVectors(value: unknown): value is Vectors {
  return isJsonObject(value) && typeof value["secret"] === "string" && Array.isArray(value["requests"]) && Array.isArray(value["replies"]);
}

function vectors(): Vectors {
  const parsed: unknown = JSON.parse(fs.readFileSync(VECTOR_FILE, "utf8"));
  assert.ok(isVectors(parsed));
  return parsed;
}

test("every request in proof_vectors.json is signed the same way here", () => {
  const { secret, requests } = vectors();
  assert.ok(requests.length >= 3);
  for (const v of requests) {
    assert.equal(sha256Hex(Buffer.from(v.body, "utf8")), v.body_sha256, v.name + ": body hash");
    const signed = proofSignedString(v.method, v.path, v.ts, v.nonce, v.body_sha256);
    assert.equal(signed, v.signed_string, v.name + ": signed string");
    assert.equal(hmacHex(secret, signed), v.proof, v.name + ": proof");
    assert.deepEqual(v.headers, { [HEADER.PROOF_TS]: v.ts, [HEADER.PROOF_NONCE]: v.nonce, [HEADER.PROOF]: v.proof });
  }
});

test("every answer in proof_vectors.json is signed the same way here", () => {
  const { secret, replies } = vectors();
  assert.ok(replies.length >= 3);
  for (const v of replies) {
    assert.equal(sha256Hex(v.body), v.body_sha256, v.name + ": body hash");
    assert.equal(replySignedString(v.nonce, v.status, v.body_sha256), v.signed_string, v.name + ": signed string");
    assert.equal(replyProof(secret, v.nonce, v.status, Buffer.from(v.body, "utf8")), v.proof, v.name + ": proof");
  }
  assert.equal(sha256Hex(undefined), sha256Hex(""));
  assert.equal(sha256Hex(null), sha256Hex(""));
});

function postOpen(): { request: ProofRequest; secret: string; at: number } {
  const { secret, requests } = vectors();
  const v = requests[1];
  assert.ok(v);
  const request: ProofRequest = {
    routeName: "summary.open",
    method: v.method,
    target: v.path,
    body: Buffer.from(v.body, "utf8"),
    headers: { host: "127.0.0.1:7817", "content-type": "application/json", ...v.headers }
  };
  return { request, secret, at: Number(v.ts) };
}

test("a vector passes inside the window, and is refused once used or outside it", () => {
  const { request, secret, at } = postOpen();
  const nonces = createNonceCache();
  assert.equal(checkProofRequest(request, secret, at + 29999, nonces).ok, true);
  const again = checkProofRequest(request, secret, at + 29999, nonces);
  assert.equal("log" in again && again.log, "refused summary.open: check proof failed (a nonce already used)");
  for (const now of [at + 30001, at - 30001]) {
    const late = checkProofRequest(request, secret, now, createNonceCache());
    assert.equal("log" in late && late.log, "refused summary.open: check proof failed (outside the window)");
  }
});

test("the checks run in order, and a request wrong in every way is named for the first", () => {
  const { request, secret, at } = postOpen();
  const headers: Record<string, HeaderValue> = {
    host: "evil.example",
    "sec-fetch-dest": "empty",
    origin: "http://evil.example",
    "x-lahe-cli-secret": secret,
    "content-type": "text/plain",
    "x-lahe-proof-ts": "soon",
    "x-lahe-proof-nonce": request.headers["x-lahe-proof-nonce"],
    "x-lahe-proof": request.headers["x-lahe-proof"]
  };
  let held: string | null = null;
  let notBefore = at + 1;
  let now = at + 40000;
  let target = "/elsewhere";
  const nonces = createNonceCache();
  const named = () => {
    const result = checkProofRequest({ ...request, headers, target }, held, now, nonces, notBefore);
    return result.ok ? "passed" : result.log.replace("refused summary.open: check ", "");
  };
  assert.equal(named(), "host failed (evil.example)");
  headers["host"] = "localhost:1";
  assert.equal(named(), "sec_fetch failed (sec-fetch-dest is a browser's)");
  delete headers["sec-fetch-dest"];
  assert.equal(named(), "origin failed (http://evil.example)");
  delete headers["origin"];
  assert.equal(named(), "proof failed (the raw secret is refused here)");
  delete headers["x-lahe-cli-secret"];
  assert.equal(named(), "content_type failed (text/plain)");
  headers["content-type"] = "application/json";
  assert.equal(named(), "proof failed (no proof)");
  headers["x-lahe-proof-ts"] = String(at);
  assert.equal(named(), "proof failed (no cli-secret to check against)");
  held = secret;
  assert.equal(named(), "proof failed (signed before the helper started)");
  notBefore = at;
  assert.equal(named(), "proof failed (outside the window)");
  now = at;
  assert.equal(named(), "proof failed (the signature does not check)");
  target = request.target ?? "";
  assert.equal(named(), "passed");
  assert.equal(named(), "proof failed (a nonce already used)");
});

test("any Sec-Fetch header is a browser's, and only summary.open refuses an Origin", () => {
  for (const name of ["sec-fetch-site", "sec-fetch-mode", "sec-fetch-dest"]) {
    const result = checkProofRequest({ routeName: "summary.read", headers: { host: "127.0.0.1:1", [name]: "" } });
    assert.equal("log" in result && result.log, "refused summary.read: check sec_fetch failed (" + name + " is a browser's)");
  }
  const read = checkProofRequest({ routeName: "summary.read", headers: { host: "127.0.0.1:1", origin: "null" }, headersOnly: true });
  assert.equal(read.ok, true);
  const open = checkProofRequest({ routeName: "summary.open", headers: { host: "127.0.0.1:1", origin: "o".repeat(300) } });
  assert.equal("log" in open && open.log, "refused summary.open: check origin failed (" + "o".repeat(200) + ")");
});

test("headers only stops before the proof, and still refuses on a header", () => {
  const headers = { host: "127.0.0.1:1", "content-type": "application/json" };
  assert.deepEqual(checkProofRequest({ routeName: "summary.open", headers, headersOnly: true }), {
    ok: true,
    review: null,
    origin: null
  });
  assert.equal(checkProofRequest({ routeName: "summary.open", headers }).ok, false);
  assert.equal(checkProofRequest({ routeName: "summary.open", headers: { host: "127.0.0.1:1" }, headersOnly: true }).ok, false);
});

test("with no time given, a signed request is outside the window", () => {
  const { request, secret } = postOpen();
  const result = checkProofRequest(request, secret, undefined, createNonceCache());
  assert.equal("log" in result && result.log, "refused summary.open: check proof failed (outside the window)");
});

test("a signature made with an empty secret never checks, and a nonce must be 32 hex characters", () => {
  const { request, secret, at } = postOpen();
  const signedWith = (key: string, nonce: string): string => {
    const text = proofSignedString(String(request.method), String(request.target), String(at), nonce, sha256Hex(request.body));
    const headers = { ...request.headers, "x-lahe-proof-nonce": nonce, "x-lahe-proof": hmacHex(key, text) };
    const result = checkProofRequest({ ...request, headers }, key, at, createNonceCache());
    return result.ok ? "passed" : result.log.replace("refused summary.open: check ", "");
  };
  assert.equal(signedWith(secret, "a".repeat(32)), "passed");
  assert.equal(signedWith("", "a".repeat(32)), "proof failed (no cli-secret to check against)");
  assert.equal(signedWith(secret, "a".repeat(31)), "proof failed (no proof)");
  assert.equal(signedWith(secret, "A".repeat(32)), "proof failed (no proof)");
});

test("without a nonce list, a request that passed everything else throws", () => {
  const { request, secret, at } = postOpen();
  assert.throws(() => checkProofRequest(request, secret, at), /nonce list/);
  assert.equal(checkProofRequest(request, "wrong", at).ok, false);
});

test("a nonce is kept until its own time plus the window, and expired ones are dropped at each look", () => {
  const nonces = createNonceCache();
  nonces.add("a", 1000);
  assert.equal(nonces.seen("a", 31000), true);
  assert.equal(nonces.seen("a", 31001), false);
  assert.equal(nonces.seen("a", 0), false, "it was dropped, not hidden");
});

test("only a request that passed puts its nonce on the list", () => {
  const { request, secret, at } = postOpen();
  const added: string[] = [];
  const nonces = { seen: () => false, add: (nonce: string) => { added.push(nonce); } };
  checkProofRequest(request, "another secret", at, nonces);
  checkProofRequest(request, secret, at + 40000, nonces);
  assert.deepEqual(added, []);
  checkProofRequest(request, secret, at, nonces);
  assert.equal(added.length, 1);
});
