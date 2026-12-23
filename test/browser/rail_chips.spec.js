/*
read-when: Changing failure chips on the rail, or when a chip is lost across a remount, navigation or dismissal.
*/

// Ranked test 33: failure chips. A chip appears, survives a remount, a
// navigation and a replay pass, and stays gone once dismissed.
//
// The reason a chip has to survive a remount is D7: the library re-creates its
// root on navigation, and a failure list that lives in the DOM is a failure
// list the reviewer loses the moment they click a link. So chips live in
// browser storage keyed by review, and the DOM is a rendering of them.
//
// DISMISSED STAYS DISMISSED, including against the same failure happening
// again. A chip that reappears on the next poll is the reviewer's own dismissal
// not working, and the underlying state is still on the status line, so
// dismissing hides the chip and never the truth.

"use strict";

const path = require("node:path");
const { test, expect, startStaticServer, forceRepaints } = require("../helpers");

const REPO_ROOT = path.join(__dirname, "..", "..");
const REVIEW = "review-1";

function railUrl(server) {
  return server.urlFor("test/fixtures/rail.html") + "?" + new URLSearchParams({ review: REVIEW }).toString();
}

test.describe("failure chips", () => {
  let pages;

  test.beforeAll(async () => {
    pages = await startStaticServer({ root: REPO_ROOT, label: "repo" });
  });

  test.afterAll(async () => {
    await pages.close();
  });

  test("a chip survives a remount, a navigation and a repaint, and stays gone once dismissed", async ({ page }) => {
    await page.goto(railUrl(pages));

    const added = await page.evaluate(() => window.__laheRail.addChip("COPY_FAILED"));
    expect(added).toBe("COPY_FAILED");
    expect(await page.evaluate(() => window.__laheRail.chips())).toHaveLength(1);

    // A remount: the rail's own root is thrown away and rebuilt, which is what
    // 2D does on navigation.
    await page.evaluate(() => window.__laheRail.remount());
    expect(
      await page.evaluate(() => window.__laheRail.chips().map((chip) => chip.code)),
      "the chip survives the rail being rebuilt"
    ).toEqual(["COPY_FAILED"]);

    // A replay pass, standing in as twenty repaints of the page underneath.
    await forceRepaints(page, 3, { target: '[data-repaint-target="live"]' });
    expect(await page.evaluate(() => window.__laheRail.chips())).toHaveLength(1);

    // A navigation: a whole new document, same review, same storage.
    await page.goto(railUrl(pages));
    expect(
      await page.evaluate(() => window.__laheRail.chips().map((chip) => chip.code)),
      "and it survives the page being navigated"
    ).toEqual(["COPY_FAILED"]);

    await page.evaluate(() => window.__laheRail.dismissChip("COPY_FAILED"));
    expect(await page.evaluate(() => window.__laheRail.chips())).toHaveLength(0);

    // The same failure happens again.
    await page.evaluate(() => window.__laheRail.addChip("COPY_FAILED"));
    expect(
      await page.evaluate(() => window.__laheRail.chips()),
      "a dismissed code does not come back on the next failure"
    ).toHaveLength(0);

    await page.goto(railUrl(pages));
    expect(
      await page.evaluate(() => window.__laheRail.chips()),
      "and it is still gone after a navigation"
    ).toHaveLength(0);

    // Dismissing hid the chip, not the truth: a different failure still shows.
    await page.evaluate(() => window.__laheRail.addChip("CSP_REFUSED"));
    expect(await page.evaluate(() => window.__laheRail.chips().map((chip) => chip.code))).toEqual([
      "CSP_REFUSED"
    ]);
  });

  test("a repeated failure counts up on one chip rather than stacking duplicates", async ({ page }) => {
    await page.goto(railUrl(pages));
    await page.evaluate(() => {
      window.__laheRail.addChip("COPY_FAILED");
      window.__laheRail.addChip("COPY_FAILED");
      window.__laheRail.addChip("COPY_FAILED");
    });
    const chips = await page.evaluate(() => window.__laheRail.chips());
    expect(chips).toHaveLength(1);
    expect(chips[0].count).toBe(3);
  });

  // A standing chip says how things are now. One left in storage by an earlier
  // load used to greet the reviewer on a page that was working.
  test("a connection chip survives a remount, and is not brought back by the next page load", async ({ page }) => {
    await page.goto(railUrl(pages));
    await page.evaluate(() => window.__laheRail.addChip("SYNC_ORIGIN_NOT_ALLOWED", "Register the origin."));
    await page.evaluate(() => window.__laheRail.remount());
    expect(await page.evaluate(() => window.__laheRail.chips().map((chip) => chip.code))).toEqual([
      "SYNC_ORIGIN_NOT_ALLOWED"
    ]);
    await page.goto(railUrl(pages));
    expect(await page.evaluate(() => window.__laheRail.chips())).toEqual([]);
  });

  test("a connection chip shows its sentence, and Details holds the rest until it is clicked", async ({ page }) => {
    await page.goto(railUrl(pages));
    const LINE = "Register the origin http://127.0.0.1:8000 for review review-1.";
    await page.evaluate((line) => {
      window.__copied = null;
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: (text) => { window.__copied = text; return Promise.resolve(); } }
      });
      window.__laheRail.addChip("SYNC_ORIGIN_NOT_ALLOWED", line);
      window.__laheRail.addChip("COPY_FAILED", "the clipboard refused");
    }, LINE);
    const read = () => page.evaluate(() => window.__laheRail.chipControls());

    const [address, copy] = await read();
    expect(address.shown).toBe(
      "Lahe doesn't know this page's address, so nothing can be sent from here yet. Your work is kept in this browser."
    );
    expect(address.details.open, "closed until asked for").toBe(false);
    expect(copy.shown, "a raw error waits behind Details on every chip").not.toContain("the clipboard refused");
    expect(copy.details.text).toBe("the clipboard refused");

    const at = address.details.rect;
    await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
    await expect.poll(async () => (await read())[0].details.open, { message: "a click opens it" }).toBe(true);
    expect((await read())[0].details.text).toContain(LINE);

    // Any other chip coming or going rebuilds the list.
    await page.evaluate(() => window.__laheRail.dismissChip("COPY_FAILED"));
    expect((await read())[0].details.open, "and it stays open when the list is rebuilt").toBe(true);
  });

  // The whole list used to be rebuilt on any change, so a "Copied" answer on
  // one chip was taken back when another chip came or went.
  test("a chip that did not change keeps what the reviewer did to it", async ({ page, browserName }) => {
    await page.goto(railUrl(pages));
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: () => Promise.resolve() }
      });
      window.__laheRail.addChip("SYNC_ORIGIN_NOT_ALLOWED", "Register the origin.");
    });
    const read = () => page.evaluate(() => window.__laheRail.chipControls());
    const at = (await read())[0].details.rect;
    await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
    await page.keyboard.press(browserName === "webkit" ? "Alt+Shift+Tab" : "Shift+Tab");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await read())[0].buttons).toEqual(["Copied"]);

    await page.evaluate(() => window.__laheRail.addChip("COPY_FAILED", "another chip"));
    await page.evaluate(() => window.__laheRail.dismissChip("COPY_FAILED"));
    expect((await read())[0].buttons, "the answer is still on the button").toEqual(["Copied"]);
  });

  // Copy-for-your-agent went on EVERY chip that had a detail, which put it on
  // the second-window chip and displaced the one button that fixes that failure
  // (Ken, live, 2026-08-18). It is opt in per code now, and never on a chip that
  // has its own action.
  test("a chip offers its own action, or a copy button, never both and never by accident", async ({ page }) => {
    await page.goto(railUrl(pages));
    await page.evaluate(() => {
      window.__laheRail.addChip("SECOND_WINDOW_REFUSED", "the window on page.html, open for the last 4 minutes");
      window.__laheRail.addChip("SYNC_ORIGIN_NOT_ALLOWED", "Register the origin http://127.0.0.1:8000 for review review-1.");
      window.__laheRail.addChip("COPY_FAILED", "the clipboard refused");
    });
    const controls = await page.evaluate(() => window.__laheRail.chipControls());
    const byCode = {};
    controls.forEach((c) => {
      byCode[c.code] = c.buttons;
    });
    expect(byCode.SECOND_WINDOW_REFUSED, "the second window is fixed right here, with one button").toEqual([
      "Review here"
    ]);
    expect(byCode.SYNC_ORIGIN_NOT_ALLOWED, "an unregistered origin is fixed by an agent, so the line is copyable").toEqual([
      "Copy for your agent"
    ]);
    expect(byCode.COPY_FAILED, "a code on neither list offers nothing, detail or not").toEqual([]);
  });

  // The exception, and the reason there is one: a STANDING code is a condition,
  // not an occurrence. The helper being down re-raises on every retry, and a
  // reviewer who read "×4" on a refusal chip counted four other windows
  // (first-real-use finding, 2026-08-14). Re-raising means "still true".
  test("a standing failure re-raised says still true, and never grows a count", async ({ page }) => {
    await page.goto(railUrl(pages));
    await page.evaluate(() => {
      window.__laheRail.addChip("HELPER_UNREACHABLE");
      window.__laheRail.addChip("HELPER_UNREACHABLE");
      window.__laheRail.addChip("HELPER_UNREACHABLE");
      window.__laheRail.addChip("SECOND_WINDOW_REFUSED");
      window.__laheRail.addChip("SECOND_WINDOW_REFUSED");
    });
    const chips = await page.evaluate(() => window.__laheRail.chips());
    expect(chips.map((chip) => chip.count)).toEqual([1, 1]);
  });
});
