/*
read-when: Changing how Lahe starts, comes back after the page changed, or runs when its script is run twice; or how a redraw puts back a new block and the caret.
*/

// The page script: one copy, no remount for a history call that goes nowhere,
// a redraw that keeps a new block's edge spaces and the caret a click just set,
// and the page scan a commit owes.

"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { test, expect, startStaticServer, pollPage } = require("../helpers");
const fw = require("./support/free_writing_page");
const { withLayer, BUNDLE_ROUTE, scriptTagFor } = require("./support/with_layer");
const protocol = require("../../src/contract/script-tag.ts");

const HELPER = "http://127.0.0.1:1";
const TOKEN = "page-script-token";

let server;

test.beforeAll(async () => {
  server = await startStaticServer({ root: fw.REPO_ROOT, label: "page-script" });
});

test.afterAll(async () => {
  await server.close();
});

function errorsOn(page) {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

/** The article's markup as the server sent it, before anything is typed. */
function keepServerCopy(page) {
  return page.evaluate(() => {
    window.__serverCopy = document.getElementById("post").innerHTML;
  });
}

function repaint(page) {
  return page.evaluate(() => {
    document.getElementById("post").innerHTML = window.__serverCopy;
  });
}

function booted(page) {
  return pollPage(page, () => !!(window.__lahe && window.__lahe.booted), undefined, { message: "the layer to boot" });
}

/** Run the layer's script again, the way a framework that runs body scripts does. */
function runScriptAgain(page, review) {
  return page.evaluate(
    ([src, attrs]) =>
      new Promise((resolve) => {
        const script = document.createElement("script");
        script.src = src;
        for (const [name, value] of attrs) script.setAttribute(name, value);
        script.onload = () => resolve();
        document.body.appendChild(script);
      }),
    [
      BUNDLE_ROUTE,
      [
        [protocol.SCRIPT_ATTR.REVIEW, review],
        [protocol.SCRIPT_ATTR.TOKEN, "fw-token"],
        [protocol.SCRIPT_ATTR.HELPER, HELPER]
      ]
    ]
  );
}

async function editFirstParagraph(page) {
  await fw.openEdit(page, "#p1");
  await page.keyboard.type(" Kept words.", { delay: 2 });
  await fw.commitByEsc(page);
}

const p1 = (page) => page.evaluate(() => document.getElementById("p1").textContent.replace(/\u00a0/g, " "));

test.describe("one copy of the script", () => {
  test("running the script again changes nothing, and an edit still comes back after a redraw", async ({ page }) => {
    const errors = errorsOn(page);
    const review = await fw.openFixture(page, server, "blog.html");
    await keepServerCopy(page);
    await editFirstParagraph(page);
    const before = await page.evaluate(() => {
      window.__first = { layer: window.LAHE.layer, handle: window.__lahe.handle };
      return window.__lahe.listenerCount();
    });

    await runScriptAgain(page, review);

    expect(
      await page.evaluate(() => window.LAHE.layer === window.__first.layer && window.__lahe.handle === window.__first.handle)
    ).toBe(true);
    expect(await page.evaluate(() => window.__lahe.listenerCount())).toBe(before);
    await repaint(page);
    await expect.poll(() => p1(page)).toContain("Kept words.");
    expect(errors).toEqual([]);
  });

  test("a rebuilt body that runs the script again keeps the first copy, which comes back to it", async ({ page }) => {
    const errors = errorsOn(page);
    const review = await fw.openFixture(page, server, "blog.html");
    await keepServerCopy(page);
    const before = await page.evaluate(() => {
      window.__first = window.__lahe.handle;
      return window.__lahe.listenerCount();
    });
    await page.evaluate(() => {
      const body = document.createElement("body");
      body.innerHTML = '<article id="post">' + window.__serverCopy + "</article>";
      document.body.replaceWith(body);
    });
    await runScriptAgain(page, review);

    await expect.poll(() => page.evaluate(() => document.querySelectorAll("#" + window.__lahe.rootId).length)).toBe(1);
    expect(await page.evaluate(() => window.__lahe.handle === window.__first)).toBe(true);
    expect(await page.evaluate(() => window.__lahe.listenerCount())).toBe(before);
    await editFirstParagraph(page);
    expect(await p1(page)).toContain("Kept words.");
    expect(errors).toEqual([]);
  });

  test("two script tags on one page start one copy, and the edit is there after a reload", async ({ page }) => {
    const errors = errorsOn(page);
    const review = "page-script-two-tags-" + process.pid;
    const config = { review: review, token: TOKEN, helper: HELPER };
    await withLayer(page, config);
    // Every boot publishes the page global once, so the count is the number of boots.
    await page.addInitScript(() => {
      let published;
      window.__boots = 0;
      Object.defineProperty(window, "__lahe", {
        configurable: true,
        get: () => published,
        set: (value) => {
          window.__boots += 1;
          published = value;
        }
      });
    });
    const fixture = fs.readFileSync(path.join(fw.REPO_ROOT, "test/fixtures/free_writing/blog.html"), "utf8");
    const url = server.urlFor("test/fixtures/free_writing/two_tags.html");
    await page.route(url, (route) =>
      route.fulfill({
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" },
        body: fixture.replace("</body>", scriptTagFor(config) + "\n" + scriptTagFor(config) + "\n</body>")
      })
    );
    await page.goto(url);
    await booted(page);
    await page.evaluate(() => window.__lahe.rail.collapse(true));
    expect(await page.evaluate(() => window.__boots)).toBe(1);
    expect(await page.evaluate(() => document.querySelectorAll("#" + window.__lahe.rootId).length)).toBe(1);

    await editFirstParagraph(page);
    await page.reload();
    await booted(page);

    await expect.poll(() => p1(page)).toContain("Kept words.");
    expect(errors).toEqual([]);
  });

  test("after a teardown, a script run again starts a new copy", async ({ page }) => {
    const review = await fw.openFixture(page, server, "blog.html");
    await page.evaluate(() => window.__lahe.teardown());
    await runScriptAgain(page, review);
    await booted(page);
    expect(await page.evaluate(() => document.querySelectorAll("#" + window.__lahe.rootId).length)).toBe(1);
  });
});

test.describe("a history call that goes nowhere", () => {
  test("twenty replaceState calls on the same page make no remount", async ({ page }) => {
    await fw.openFixture(page, server, "blog.html");
    await fw.openEdit(page, "#p1");
    const before = await page.evaluate(() => window.__lahe.counters.remounts);

    await page.evaluate(() => {
      for (let i = 0; i < 20; i += 1) history.replaceState({}, "", location.pathname + "?scrolled=" + i + "#at");
    });

    expect(await page.evaluate(() => window.__lahe.counters.remounts)).toBe(before);
    expect(await page.evaluate(() => window.__lahe.isEditing())).toBe(true);
  });

  test("a move to another page still remounts, and so does the move back", async ({ page }) => {
    await fw.openFixture(page, server, "blog.html");
    const before = await page.evaluate(() => window.__lahe.counters.remounts);
    await page.evaluate(() => {
      const home = location.pathname;
      history.pushState({}, "", "/elsewhere");
      history.replaceState({}, "", home);
    });
    expect(await page.evaluate(() => window.__lahe.counters.remounts)).toBe(before + 2);
  });
});

test.describe("what a redraw puts back", () => {
  test("a new block keeps the space typed at each of its edges", async ({ page }) => {
    await fw.openFixture(page, server, "blog.html");
    await keepServerCopy(page);
    await fw.openEdit(page, "#p1");
    await page.keyboard.press("Enter");
    await page.keyboard.type(" Trail ", { delay: 2 });
    const added = () =>
      page.evaluate(() => window.__lahe.handle.editing.sessionElements()[1].textContent.replace(/\u00a0/g, " "));
    expect(await added()).toBe(" Trail ");

    const restores = await page.evaluate(() => window.__lahe.handle.protection.counters.restores);
    await repaint(page);
    await pollPage(page, (was) => window.__lahe.handle.protection.counters.restores > was, restores, { message: "the run to be restored" });

    expect(await added()).toBe(" Trail ");
    await page.keyboard.type("on", { delay: 2 });
    expect(await added()).toBe(" Trail on");
  });

  test("a redraw just after a click puts the caret where the click put it", async ({ page }) => {
    await fw.openFixture(page, server, "blog.html");
    await keepServerCopy(page);
    await fw.openEdit(page, "#p1");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Hello world.", { delay: 2 });
    const restores = await page.evaluate(() => window.__lahe.handle.protection.counters.restores);

    // A click and the redraw in one task, so no selectionchange has run yet.
    await page.evaluate(() => {
      const block = window.__lahe.handle.editing.sessionElements()[1];
      const range = document.createRange();
      range.setStart(block.firstChild, 5);
      range.collapse(true);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      block.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
      document.getElementById("post").innerHTML = window.__serverCopy;
    });
    await pollPage(page, (was) => window.__lahe.handle.protection.counters.restores > was, restores, { message: "the run to be restored" });
    await page.keyboard.type("X", { delay: 2 });

    expect(
      await page.evaluate(() => window.__lahe.handle.editing.sessionElements()[1].textContent.replace(/\u00a0/g, " "))
    ).toBe("HelloX world.");
  });
});

test.describe("the page scan a commit owes", () => {
  test("a reload that is about to happen takes the waiting scan first", async ({ page }) => {
    await page.clock.install();
    await fw.openFixture(page, server, "blog.html");
    await editFirstParagraph(page);
    await page.reload();
    await booted(page);
    await pollPage(page, () => window.__lahe.settled() === true, undefined, { message: "boot to settle" });
    await page.clock.pauseAt(new Date(Date.now() + 60000));
    await page.evaluate(() => {
      window.__lahe.handle.interactionBusy(0);
      // A scan reads the words of every block; nothing else reads those of the last one.
      const { get } = Object.getOwnPropertyDescriptor(Node.prototype, "textContent");
      const last = Array.from(document.querySelectorAll("p")).at(-1);
      window.__scans = 0;
      Object.defineProperty(last, "textContent", {
        get() {
          window.__scans += 1;
          return get.call(this);
        }
      });
      window.__lahe.handle.sync.noteTargetMtime("2000-01-01T00:00:00.000Z");
      window.__lahe.handle.sync.noteTargetMtime("2000-01-02T00:00:00.000Z");
    });
    await page.clock.runFor(1400);
    const reverted = await page.evaluate(() => {
      const id = window.__lahe.items().find((item) => item.kind === "edit").id;
      return window.__lahe.handle.editing.undo(id).reverted;
    });
    expect(reverted).toBe(true);
    expect(await page.evaluate(() => window.__scans)).toBe(0);

    await page.clock.runFor(100);

    expect(await page.evaluate(() => window.__scans)).toBe(1);
  });
});
