/*
 * read-when: Changing src/server/http/dispatch.ts, review-requests.ts, command-requests.ts, preflight.ts or signed-requests.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import net from "node:net";
import type { TestContext } from "node:test";
import { test } from "node:test";
import { route } from "../../../../src/contract/routes.ts";
import { isJsonObject } from "../../../../src/contract/json-object.ts";
import { dispatched, PAGES_PORT, SECRET } from "./support/dispatched.ts";
import type { Dispatched, Wanted } from "./support/dispatched.ts";
import { ask, askAndLeave, until } from "./support/wire.ts";
import type { Asked, Sent } from "./support/wire.ts";

const HEALTH = route("health").path;
const ORIGIN = "null";

function loopback(port: number): string {
  return "127.0.0.1:" + String(port);
}

function json(sent: Sent): Record<string, unknown> {
  const value: unknown = JSON.parse(sent.text);
  assert.ok(isJsonObject(value));
  return value;
}

function codeOf(sent: Sent): unknown {
  const error = json(sent)["error"];
  return isJsonObject(error) ? error["code"] : null;
}

function fromPage(made: Dispatched, extra: Readonly<Record<string, string>> = {}): Record<string, string> {
  return {
    host: loopback(made.api),
    origin: ORIGIN,
    "x-lahe-client": "layer",
    "x-lahe-token": made.token,
    "content-type": "application/json",
    ...extra
  };
}

function fromCli(made: Dispatched, extra: Readonly<Record<string, string>> = {}): Record<string, string> {
  return {
    host: loopback(made.api),
    "x-lahe-client": "cli",
    "x-lahe-cli-secret": SECRET,
    "content-type": "application/json",
    ...extra
  };
}

async function at(port: number, host: string | null, path: string = HEALTH): Promise<Sent> {
  return ask(port, { path, headers: host === null ? {} : { host } });
}

test("the Host decides first, on every listener", async (t) => {
  const made = await dispatched(t, { lahe: false });
  const name = "s-1.lahe.localhost:" + String(PAGES_PORT);
  const library = "library.lahe.localhost:" + String(PAGES_PORT);
  for (const port of [made.api, made.pages]) {
    assert.equal((await at(port, loopback(port))).status, 200);
    assert.equal((await at(port, "localhost:9")).status, 200);
    const atLibrary = await at(port, library);
    assert.equal(codeOf(atLibrary), "PROTO_BAD_HOST", "the Library's name reaches the Library only");
    assert.equal((await at(port, library, "/catalog")).status, 200);
    assert.equal(codeOf(await at(port, "evil.example")), "PROTO_BAD_HOST");
    assert.equal(codeOf(await at(port, "s-1.lahe:" + String(PAGES_PORT))), "PROTO_BAD_HOST", ".lahe is not proved");
  }
  assert.equal(codeOf(await at(made.api, name)), "PROTO_BAD_HOST", "a page's name is not answered on the API port");
  assert.equal((await at(made.pages, name)).text, "page");
  assert.deepEqual(made.served, ["s-1"]);
  const refused = await at(made.api, "evil.example", "/catalog");
  assert.equal(refused.headers["x-frame-options"], "DENY", "a refused Library address keeps the Library's policies");
});

test(".lahe is answered while it is proved", async (t) => {
  const made = await dispatched(t, { lahe: true });
  const short = "s-1.lahe:" + String(PAGES_PORT);
  assert.equal((await at(made.pages, short)).text, "page");
  assert.equal(codeOf(await at(made.api, short)), "PROTO_BAD_HOST");
});

test("a refused Host is one line, and there are at most 256 of them", async (t) => {
  const made = await dispatched(t);
  for (let i = 0; i < 3; i += 1) await at(made.api, "same.example");
  assert.equal(made.world.lines.filter((line) => line.includes("same.example")).length, 1);
  for (let i = 0; i < 300; i += 1) await at(made.api, "h" + String(i) + ".example");
  assert.equal(made.world.lines.filter((line) => line.includes("refused Host \"")).length, 256);
  assert.equal(made.world.lines.filter((line) => line.includes("further refused Hosts")).length, 1);
  assert.equal(made.world.lines.some((line) => line.includes("/lahe/v1/health")), false, "never the path");
});

test("only a plain health is answered while the server is starting", async (t) => {
  const made = await dispatched(t, { waiting: true });
  const plain = await at(made.api, loopback(made.api));
  assert.equal(json(plain)["starting"], true);
  assert.equal(json(plain)["state_id"], "state-1");
  const held = [
    ask(made.api, { path: HEALTH + "?review=r_one", headers: { host: loopback(made.api) } }),
    ask(made.api, { path: HEALTH, headers: { host: loopback(made.api), origin: ORIGIN } }),
    at(made.api, "evil.example")
  ];
  await made.settled(4);
  made.ready();
  const [withQuery, fromAPage, strange] = await Promise.all(held);
  assert.ok(withQuery !== undefined && fromAPage !== undefined && strange !== undefined);
  assert.equal(json(withQuery)["starting"], undefined);
  assert.equal(json(fromAPage)["starting"], undefined);
  assert.equal(codeOf(strange), "PROTO_BAD_HOST");
});

async function refusals(made: Dispatched): Promise<Sent[]> {
  const events = route("events.append").path;
  return [
    await ask(made.api, { path: events + "?review=r_one", method: "POST", headers: fromPage(made, { "x-lahe-token": "wrong" }), body: "{}" }),
    await ask(made.api, { path: route("review.read").path + "?review=r_one", headers: fromPage(made, { origin: "https://evil.example" }) }),
    await ask(made.api, { path: route("review.read").path + "?review=r_none", headers: fromPage(made) }),
    await ask(made.api, { path: "/lahe/v1/nothing", headers: fromPage(made) }),
    await ask(made.api, { path: events, method: "POST", headers: fromPage(made, { host: "evil.example" }), body: "{}" })
  ];
}

test("a refusal carries no CORS header", async (t) => {
  const made = await dispatched(t);
  const sent = await refusals(made);
  assert.deepEqual(sent.map((one) => one.status), [401, 403, 404, 404, 400]);
  for (const one of sent) {
    assert.equal(one.headers["access-control-allow-origin"], undefined, one.text);
    assert.equal(one.headers["cache-control"], "no-store");
  }
});

test("a checked review route echoes the origin it checked, and a command route echoes none", async (t) => {
  const made = await dispatched(t);
  const read = await ask(made.api, { path: route("review.read").path + "?review=r_one", headers: fromPage(made) });
  assert.equal(read.status, 200, read.text);
  assert.equal(read.headers["access-control-allow-origin"], ORIGIN);
  assert.equal(read.headers["cache-control"], "no-store");
  const retire = route("review.retire").path;
  const done = await ask(made.api, { path: retire, method: "POST", headers: fromCli(made), body: "{}" });
  assert.equal(done.status, 400, done.text);
  assert.equal(done.headers["access-control-allow-origin"], undefined);
  const paged = await ask(made.api, { path: retire, method: "POST", headers: fromCli(made, { origin: ORIGIN }), body: "{}" });
  assert.equal(paged.status, 403);
  assert.equal(paged.headers["access-control-allow-origin"], undefined);
});

test("the review is the one the address names, before the one the body names", async (t) => {
  const made = await dispatched(t);
  const events = route("events.append").path;
  const body = JSON.stringify({ review: "r_two", events: [] });
  const named = await ask(made.api, { path: events + "?review=r_one", method: "POST", headers: fromPage(made), body });
  assert.equal(named.status, 200, named.text);
  const bodyOnly = await ask(made.api, { path: events, method: "POST", headers: fromPage(made), body });
  assert.equal(bodyOnly.status, 401, "the other review's token was not given");
});

test("a Library address is matched as it came, not as it would be read", async (t) => {
  const made = await dispatched(t);
  const sent = await ask(made.api, { path: "/catalog/assets/../../lahe/v1/catalog/list", headers: { host: loopback(made.api), "sec-fetch-site": "same-origin" } });
  assert.equal(sent.status, 404, sent.text);
  assert.equal(sent.headers["x-frame-options"], "DENY");
});

test("an address that is none is a 400, and never a fault", async (t) => {
  const made = await dispatched(t);
  for (const path of ["//", "http://[/x"]) {
    const sent = await ask(made.api, { path, headers: { host: loopback(made.api) } });
    assert.equal(sent.status, 400, path);
    assert.equal(codeOf(sent), "PROTO_BAD_REQUEST");
  }
  const long = await ask(made.api, { path: "/" + "a".repeat(70_000), headers: { host: loopback(made.api) } }).then(
    (sent) => sent.status,
    () => 431
  );
  assert.ok(long < 500, String(long));
  assert.equal(made.world.lines.some((line) => line.includes("unhandled")), false);
});

async function faulting(t: TestContext, extra: Wanted = {}): Promise<Dispatched> {
  return dispatched(t, {
    ...extra,
    deps: (deps) => ({
      reviews: {
        ...deps.reviews,
        claimWindow: () => {
          throw new Error("cannot open /secret/state/windows.json");
        },
        touch: (id, client) => {
          if (client === "cli") throw new Error("cannot open /secret/state/meta.json");
          return deps.reviews.touch(id, client);
        }
      }
    })
  });
}

test("a handler that throws says nothing of why, to the origin that was checked", async (t) => {
  const made = await faulting(t);
  const claim = route("window.claim").path;
  const body = JSON.stringify({ review: "r_one", window_id: "w" });
  const sent = await ask(made.api, { path: claim, method: "POST", headers: fromPage(made), body });
  assert.equal(sent.status, 500);
  assert.equal(codeOf(sent), "PROTO_SERVER_ERROR");
  assert.equal(sent.text.includes("secret"), false);
  assert.equal(sent.headers["access-control-allow-origin"], ORIGIN);
  assert.ok(made.world.lines.some((line) => line.includes("route window.claim failed")));
});

test("a fault outside a handler is readable only by an origin that may ask", async (t) => {
  const made = await faulting(t);
  const read: Asked = { path: route("review.read").path + "?review=r_one", headers: fromPage(made, { "x-lahe-client": "cli" }) };
  const sent = await ask(made.api, read);
  assert.equal(sent.status, 500);
  assert.equal(sent.text.includes("secret"), false);
  assert.equal(sent.headers["access-control-allow-origin"], ORIGIN);
});

test("a page that cannot be served says only that", async (t) => {
  const made = await dispatched(t, { pageFails: true });
  const sent = await at(made.pages, "s-1.lahe.localhost:" + String(PAGES_PORT));
  assert.equal(sent.status, 500);
  assert.equal(sent.text, "could not serve this page\n");
  assert.ok(made.world.lines.some((line) => line.includes("unhandled error serving a page of s-1")));
});

test("no preflight is approved for a signed path, a Library path or a strange origin", async (t) => {
  const made = await dispatched(t);
  const preflight = (path: string, origin: string): Promise<Sent> =>
    ask(made.api, { path, method: "OPTIONS", headers: { host: loopback(made.api), origin } });
  const signed = await preflight(route("summary.open").path, ORIGIN);
  assert.equal(signed.status, 401);
  const library = await preflight(route("catalog.list").path, ORIGIN);
  assert.equal(library.status, 403);
  assert.equal(library.headers["access-control-allow-origin"], undefined);
  assert.equal(library.headers["x-frame-options"], "DENY");
  const strange = await preflight(route("events.append").path, "https://evil.example");
  assert.equal(strange.status, 403);
  assert.equal(strange.headers["access-control-allow-origin"], undefined);
  const known = await preflight(route("events.append").path, ORIGIN);
  assert.equal(known.status, 204);
  assert.equal(known.headers["access-control-allow-origin"], ORIGIN);
});

test("the body of a request nobody will answer is not read", async (t) => {
  const made = await dispatched(t);
  const post = (path: string, headers: Readonly<Record<string, string>>): Promise<Sent> =>
    ask(made.api, { path, method: "POST", headers, body: "{}" });
  await post(route("events.append").path, { host: "evil.example" });
  await post("/lahe/v1/nothing", { host: loopback(made.api) });
  await post(route("summary.open").path, { host: loopback(made.api), origin: ORIGIN, "content-type": "application/json" });
  assert.equal(made.dispatch.bodiesBegun(), 0);
  await post(route("events.append").path, { host: loopback(made.api) });
  assert.equal(made.dispatch.bodiesBegun(), 1);
});

test("a body that broke off is one line and no answer anybody hears", async (t) => {
  const made = await dispatched(t);
  for (const name of ["events.append", "catalog.open"] as const) {
    const socket = net.connect(made.api, "127.0.0.1");
    socket.write(
      "POST " + route(name).path + " HTTP/1.1\r\nHost: " + loopback(made.api) + "\r\nContent-Length: 100\r\n\r\nhalf"
    );
    await made.settled(name === "events.append" ? 1 : 2);
    socket.destroy();
  }
  await until(() => made.world.lines.filter((line) => line.includes("PROTO_BAD_REQUEST")).length === 2);
});

test("a post whose page left before its turn is stored", async (t) => {
  const made = await dispatched(t, { waiting: true });
  const wire = { ...fromPage(made) };
  const events = route("events.append").path;
  askAndLeave([
    { port: made.api, path: events, method: "POST", headers: wire, body: JSON.stringify({ review: "r_one", events: [] }) }
  ]);
  await made.settled(1);
  made.ready();
  await until(() => made.deps.reviews.lastSeenAt("r_one") !== null);
});

test("an empty review in the address reaches the check as it came, not as no review at all", async (t) => {
  const made = await dispatched(t);
  await ask(made.api, { path: route("records.read").path + "?review=", headers: fromPage(made) });
  const line = made.world.lines.find((one) => one.includes("records.read"));
  assert.ok(line !== undefined);
  assert.equal(line.includes("(null)"), false, line);
});

test("health leaves out whether a .lahe address is known while nobody can tell", async (t) => {
  const short = "http://s-1.lahe:" + String(PAGES_PORT);
  const told = async (made: Dispatched): Promise<unknown> => {
    const said = json(await ask(made.api, { path: HEALTH + "?review=r_one", headers: { host: loopback(made.api), origin: short, "x-lahe-client": "layer" } }));
    assert.equal(said["ok"], true);
    return said["address_known"];
  };
  assert.equal(await told(await dispatched(t, { lahe: false, laheOn: true })), undefined);
  assert.equal(await told(await dispatched(t, { lahe: false, laheOn: false })), false);
});
