/*
read-when: Changing what the page says when it cannot reach Lahe, or what it does while Lahe is slow, or when a connection chip shows too soon, too late or for the wrong cause.
*/

// The connection messages against a real helper and a real browser: a short gap
// is quiet, a long one gets one plain sentence, and an address nobody
// registered is never mistaken for an outage or the other way round. The
// timing rules in detail are in test/unit/page_messages.test.js, on a mocked
// clock; here the stalls, refused preflights and restarts are real ones.
//
// "Nothing was shown" is a claim about the whole gap, not about its end, so the
// page keeps every chip and every status the rail was ever given.

"use strict";

const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");

const { test, expect, pollPage, pollUntil, startStaticServer, startService, readEventLog } = require("../helpers");
const { layerBundle } = require("./support/bundles.js");
const protocol = Object.assign({}, require("../../src/contract/routes.ts"), require("../../src/contract/script-tag.ts"));

const REVIEW = "page-messages";
const LONG = 30000; // the ten-second grace, and room for a loaded machine

/** How long something in the scenario takes, not a wait for the page to settle. */
function takes(ms) {
  const from = Date.now();
  return pollUntil(() => Date.now() - from >= ms, { timeoutMs: ms + 10000, message: ms + "ms to pass" });
}

/**
 * A busy machine: the real helper, with every answer (preflights included)
 * held back for `delayMs`. The helper does its work at once and is asked
 * whatever the page asks, so `posts` is every post the page made, answered or
 * abandoned.
 */
async function slowDown(helper, delayMs) {
  const posts = [];
  const atOnce = { now: Object.create(null), most: 0 };
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const kind = req.method + " " + req.url.split("?")[0];
      const body = Buffer.concat(chunks);
      if (kind === "POST " + protocol.route("events.append").path) posts.push(...JSON.parse(body).events);
      atOnce.now[kind] = (atOnce.now[kind] || 0) + 1;
      atOnce.most = Math.max(atOnce.most, atOnce.now[kind]);
      const onward = http.request(
        helper.url + req.url,
        { method: req.method, headers: Object.assign({}, req.headers, { host: new URL(helper.url).host }) },
        (answer) => {
          const parts = [];
          answer.on("data", (part) => parts.push(part));
          answer.on("end", async () => {
            await takes(delayMs);
            atOnce.now[kind] -= 1;
            res.writeHead(answer.statusCode, answer.headers);
            res.end(Buffer.concat(parts));
          });
        }
      );
      onward.on("error", () => res.destroy());
      onward.end(body);
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: "http://127.0.0.1:" + server.address().port,
    posts,
    mostAtOnce: () => atOnce.most,
    close: () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      })
  };
}

test.describe("what the page says when it cannot reach Lahe", () => {
  let dir;
  let site;
  let helper;
  let token;
  let slow;

  test.beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-page-messages-"));
    fs.writeFileSync(path.join(dir, "lahe-layer.js"), await layerBundle());
    site = await startStaticServer({ root: dir, label: "page-messages" });
    helper = null;
    slow = null;
  });

  test.afterEach(async () => {
    if (slow) await slow.close();
    if (helper && helper.alive()) await helper.kill9();
    if (site) await site.close();
  });

  async function start(allowedOrigins) {
    helper = await startService({ args: ["--port", "0"], reviews: [REVIEW], allowedOrigins });
    token = helper.tokenFor(REVIEW);
    writePage(token);
  }

  /** The same port, state folder and token: a restart as the page meets it. */
  async function restart(allowedOrigins) {
    helper = await startService({
      stateDir: helper.stateDir,
      reviews: [REVIEW],
      allowedOrigins,
      env: { LAHE_PORT: String(helper.port), LAHE_TOKEN: token }
    });
  }

  // The library comes from beside the page, so the page can open while the
  // helper is stalled.
  function writePage(pageToken, helperUrl) {
    fs.writeFileSync(
      path.join(dir, "page.html"),
      '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>Plan</title></head><body>\n' +
        '<p id="body">Four easy miles on Tuesday, and rest on Wednesday.</p>\n' +
        protocol.scriptTag({ src: "lahe-layer.js", review: REVIEW, token: pageToken, helper: helperUrl || helper.url }) +
        "\n</body></html>\n"
    );
  }

  async function open(page) {
    await page.goto(site.urlFor("page.html"));
    await pollPage(page, () => !!(window.__lahe && window.__lahe.booted), undefined, { message: "the layer to boot" });
    await page.evaluate(() => {
      const rail = window.__lahe.rail;
      const seen = { chips: rail.failures.list().map((f) => f.code), statuses: [window.__lahe.status()] };
      const record = (owner, name, list, read) => {
        const real = owner[name];
        owner[name] = function (value) {
          const got = real.apply(owner, arguments);
          if (list.indexOf(read(value)) === -1) list.push(read(value));
          return got;
        };
      };
      record(rail.failures, "add", seen.chips, (failure) => failure.code);
      record(rail, "setStatusLine", seen.statuses, (status) => status);
      window.__shown = seen;
    });
  }

  const shown = (page) => page.evaluate(() => window.__shown);
  const polls = (page) => page.evaluate(() => window.__lahe.handle.sync.status().counters.polls);
  const chips = (page) => page.evaluate(() => window.__lahe.rail.chipControls());

  /** The status dot's hover words, and what a click on it copies. */
  async function dot(page) {
    await page.evaluate(() => {
      window.__copied = null;
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: (text) => { window.__copied = text; return Promise.resolve(); } }
      });
    });
    const line = await page.evaluate(() => window.__lahe.rail.statusLineInfo());
    await page.mouse.click(line.dotRect.x + line.dotRect.width / 2, line.dotRect.y + line.dotRect.height / 2);
    await pollPage(page, () => typeof window.__copied === "string", undefined, { message: "the dot to copy" });
    return { tip: line.dotTip, copied: await page.evaluate(() => window.__copied) };
  }

  function reads(page, status, timeoutMs) {
    return pollPage(page, (want) => window.__lahe.status() === want, status, {
      timeoutMs: timeoutMs || 15000,
      message: "the status to read " + status
    });
  }

  function morePolls(page, from, more) {
    return pollPage(page, (n) => window.__lahe.handle.sync.status().counters.polls >= n, from + more, {
      timeoutMs: 15000,
      message: more + " more polls"
    });
  }

  async function comment(page, words) {
    await page.evaluate(() => {
      const range = document.createRange();
      range.selectNodeContents(document.getElementById("body"));
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await page.keyboard.press("ControlOrMeta+Shift+KeyC");
    await pollPage(page, () => !!window.__lahe.focusedBoxQuote(), undefined, { message: "the comment box to open" });
    await page.keyboard.type(words);
    await page.keyboard.press("ControlOrMeta+Enter");
  }

  function logged(words) {
    return pollUntil(() => JSON.stringify(readEventLog(helper.stateDir, REVIEW)).includes(words), {
      timeoutMs: 15000,
      message: "the words to reach the helper's log"
    });
  }

  test("a new page that opens while Lahe is stalled for a few seconds says nothing, and recovers", async ({ page }) => {
    await start([site.origin]);
    await helper.suspend();
    await open(page);
    await morePolls(page, 0, 1);
    await takes(4000);
    await helper.resume();
    await reads(page, "stored");
    expect((await shown(page)).chips).toEqual([]);
    expect((await shown(page)).statuses).not.toContain("kept_locally");
  });

  test("a helper that takes three and a half seconds over every answer: no chip, the reply arrives, and nothing is posted twice", async ({ page }) => {
    test.setTimeout(120000);
    await start([site.origin]);
    slow = await slowDown(helper, 3500);
    writePage(token, slow.url);
    await open(page);
    await reads(page, "stored", LONG);
    await comment(page, "Said to a slow helper.");
    await logged("Said to a slow helper.");
    const item = await page.evaluate(() => window.__lahe.items()[0]);
    fs.appendFileSync(
      path.join(helper.stateDir, "reviews", REVIEW, "replies-claude.jsonl"),
      JSON.stringify({ item: item.id, rev: item.rev, status: "handled", agent: "claude" }) + "\n"
    );
    await pollPage(page, () => window.__lahe.items()[0].state === "handled", undefined, {
      timeoutMs: LONG,
      message: "the reply to reach the card"
    });
    // Three beats of the claim, which is how long a lost first claim takes to
    // be mistaken for a second window.
    await takes(30000);
    expect(await shown(page)).toEqual({ chips: [], statuses: expect.not.arrayContaining(["kept_locally"]) });
    const ids = slow.posts.map((event) => event.event_id);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size, "each event was posted once").toBe(ids.length);
    expect(slow.mostAtOnce(), "never two of one kind at once").toBe(1);
  });

  test("a stall past ten seconds gets the chip, and the answers it held back clear it", async ({ page }) => {
    await start([site.origin]);
    await open(page);
    await reads(page, "stored");

    await helper.suspend();
    await comment(page, "Typed into the silence.");
    await reads(page, "kept_locally", LONG);
    expect((await chips(page)).map((chip) => chip.code)).toEqual(["HELPER_UNREACHABLE"]);

    await helper.resume();
    await reads(page, "stored");
    expect(await chips(page)).toEqual([]);
    await logged("Typed into the silence.");
    const counters = await page.evaluate(() => window.__lahe.handle.sync.status().counters);
    expect(counters.timeouts, "no request was given up on").toBe(0);
  });

  test("a restart says nothing, and words typed during it reach Lahe afterwards", async ({ page }) => {
    await start([site.origin]);
    await open(page);
    await reads(page, "stored");

    await helper.kill9();
    const at = await polls(page);
    await comment(page, "Typed while it was restarting.");
    await morePolls(page, at, 2);
    await restart([site.origin]);

    await logged("Typed while it was restarting.");
    await reads(page, "stored");
    expect((await shown(page)).chips).toEqual([]);
    expect((await shown(page)).statuses).not.toContain("kept_locally");
  });

  test("a long outage gets one plain chip with its Details closed, and clears by itself", async ({ page }) => {
    await start([site.origin]);
    await open(page);
    await reads(page, "stored");

    await helper.kill9();
    await comment(page, "Typed during the outage.");
    await reads(page, "kept_locally", LONG);

    const [chip, ...others] = await chips(page);
    expect(others).toEqual([]);
    expect(chip.shown).toBe("Lahe isn't answering. Your work is kept in this browser and will send when it's back.");
    expect(chip.details.open).toBe(false);
    expect(chip.details.text).toContain(helper.url);
    await page.mouse.click(chip.details.rect.x + 5, chip.details.rect.y + chip.details.rect.height / 2);
    await expect.poll(async () => (await chips(page))[0].details.open, { message: "a click opens Details" }).toBe(true);

    await restart([site.origin]);
    await logged("Typed during the outage.");
    await reads(page, "stored");
    expect(await chips(page), "the chip goes when the outage does").toEqual([]);
    expect((await shown(page)).chips, "and it was the only one there ever was").toEqual(["HELPER_UNREACHABLE"]);
    expect((await shown(page)).statuses, "the record the quiet cases rest on does see an outage").toContain("kept_locally");
  });

  test("an address nobody registered gets the address chip, never the other one, and clears once it is registered", async ({ page }) => {
    await start(["http://127.0.0.1:1"]);
    await open(page);
    await pollPage(page, () => window.__lahe.failures().length > 0, undefined, { timeoutMs: LONG, message: "a chip" });

    const [chip] = await chips(page);
    expect(chip.code).toBe("SYNC_ORIGIN_NOT_ALLOWED");
    expect(chip.shown).toBe(
      "Lahe doesn't know this page's address, so nothing can be sent from here yet. Your work is kept in this browser."
    );
    expect(chip.buttons).toEqual(["Copy for your agent"]);
    for (const part of [site.urlFor("page.html"), "origin " + site.origin, REVIEW]) expect(chip.details.text).toContain(part);

    // The dot changes with the chip, so it says the same thing.
    const status = await dot(page);
    expect(status.tip).toContain("Lahe doesn't know this page's address");
    expect(status.tip).not.toMatch(/is down|is back/);
    expect(status.copied).toContain("Register the origin " + site.origin);

    await helper.kill9();
    await restart([site.origin]);
    await reads(page, "stored", LONG);
    expect(await chips(page)).toEqual([]);
    expect((await shown(page)).chips).toEqual(["SYNC_ORIGIN_NOT_ALLOWED"]);
  });

  test("a page with a token Lahe refuses is told about the page, not about its address or an outage", async ({ page }) => {
    await start([site.origin]);
    writePage("not-the-token");
    await open(page);
    await pollPage(page, () => window.__lahe.failures().length > 0, undefined, { timeoutMs: LONG, message: "a chip" });
    expect((await chips(page))[0].buttons).toEqual(["Copy for your agent"]);
    expect((await shown(page)).chips).toEqual(["SYNC_UNAUTHORIZED"]);
  });
});

test.describe("a server that answers with a redirect", () => {
  let dir;
  let site;
  let first;
  let second;

  /** A server that lets the page ask it anything, then does `answer`. */
  async function open(answer) {
    const server = http.createServer((req, res) => {
      const cors = {
        "access-control-allow-origin": req.headers.origin || "*",
        "access-control-allow-headers": req.headers["access-control-request-headers"] || "*",
        "access-control-allow-methods": "GET, POST"
      };
      if (req.method === "OPTIONS") {
        res.writeHead(204, cors);
        res.end();
        return;
      }
      answer(req, res, cors);
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    server.url = "http://127.0.0.1:" + server.address().port;
    return server;
  }

  const close = (server) =>
    new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    });

  test.beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-redirect-"));
    fs.writeFileSync(path.join(dir, "lahe-layer.js"), await layerBundle());
    site = await startStaticServer({ root: dir, label: "redirect" });
    first = null;
    second = null;
  });

  test.afterEach(async () => {
    if (first) await close(first);
    if (second) await close(second);
    if (site) await site.close();
  });

  test("it is not followed, so the token is never sent on", async ({ page }) => {
    const sent = [];
    const heard = [];
    second = await open((req, res, cors) => {
      heard.push(req.url);
      res.writeHead(200, cors);
      res.end("{}");
    });
    first = await open((req, res, cors) => {
      sent.push(req.headers["x-lahe-token"] || null);
      res.writeHead(307, Object.assign({ location: second.url + req.url }, cors));
      res.end();
    });
    fs.writeFileSync(
      path.join(dir, "page.html"),
      '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>Plan</title></head><body>\n' +
        "<p>Rest on Wednesday.</p>\n" +
        protocol.scriptTag({ src: "lahe-layer.js", review: REVIEW, token: "a-token-to-keep", helper: first.url }) +
        "\n</body></html>\n"
    );
    await page.goto(site.urlFor("page.html"));
    await pollUntil(() => sent.includes("a-token-to-keep"), { timeoutMs: LONG, message: "a request with the token" });
    await takes(1500);
    expect(heard).toEqual([]);
  });
});
