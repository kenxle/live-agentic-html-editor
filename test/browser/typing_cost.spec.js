/*
read-when: Changing what runs on each keystroke of a hand edit, or when typing in an edit lags.
*/

// Typing in an edit repaints the card being typed, not the whole rail.
//
// Each keystroke in an edit writes the record and tells the rail. That used to
// repaint every hand-edit card and run the Done tab's full refresh, and every
// card repaint relabeled every Send button. The cost grew with the square of
// the card count: on a real review with 67 cards, one keystroke took about
// 300 ms and typing fell seconds behind.
//
// This spec counts the repaints, not the milliseconds, so it holds on a slow
// machine: with earlier edits on the page, a keystroke repaints one card and
// does not run the Done tab's refresh.

"use strict";

const path = require("node:path");
const { test, expect, startStaticServer, pollPage, placeCaret } = require("../helpers");

const REPO_ROOT = path.join(__dirname, "..", "..");
const FIXTURE = "test/fixtures/edits-tab-doc.html";
const EARLIER = ["one", "two", "three", "four"];
const TYPED = "abcdefghij";

async function openEdit(page, blockId) {
  await placeCaret(page, { selector: "#" + blockId, offset: 0 });
  await page.keyboard.press("ControlOrMeta+Shift+KeyE");
  await pollPage(
    page,
    (id) => {
      const state = window.__lahe.editState();
      return state.open && state.blockId === id;
    },
    blockId,
    { message: "Cmd-Shift-E to put #" + blockId + " into edit state" }
  );
  const length = await page.evaluate((id) => document.getElementById(id).textContent.length, blockId);
  await placeCaret(page, { selector: "#" + blockId, offset: length });
}

async function commitEdit(page) {
  await page.keyboard.press("Escape");
  await pollPage(page, () => window.__laheEdits.isEditing() === false, undefined, {
    message: "Esc to commit the edit"
  });
}

test.describe("typing in an edit", () => {
  let pages;

  test.beforeAll(async () => {
    pages = await startStaticServer({ root: REPO_ROOT, label: "typing-cost" });
  });

  test.afterAll(async () => {
    await pages.close();
  });

  test("a keystroke repaints one card and leaves the Done tab alone", async ({ page }) => {
    await page.goto(server(pages));
    await pollPage(page, () => !!window.__lahe && !!window.__laheEdits, undefined, {
      message: "the real boot"
    });

    for (const id of EARLIER) {
      await openEdit(page, id);
      await page.keyboard.type(" More.", { delay: 10 });
      await commitEdit(page);
    }

    await openEdit(page, "format");
    // The first keystroke makes the record; count from the second on.
    await page.keyboard.type(" ", { delay: 10 });

    await page.evaluate(() => {
      const counts = { upsert: 0, doneRefresh: 0 };
      window.__typingCounts = counts;
      const rail = window.__laheEdits.rail;
      const upsert = rail.upsertCard;
      rail.upsertCard = function () {
        counts.upsert += 1;
        return upsert.apply(this, arguments);
      };
      const done = window.__laheEdits.doneTab();
      const refresh = done.refresh;
      done.refresh = function () {
        counts.doneRefresh += 1;
        return refresh.apply(this, arguments);
      };
    });

    await page.keyboard.type(TYPED, { delay: 10 });
    await pollPage(
      page,
      (want) => document.getElementById("format").textContent.endsWith(want),
      TYPED,
      { message: "every typed character on the page" }
    );

    const counts = await page.evaluate(() => window.__typingCounts);
    expect(counts.doneRefresh, "the Done tab is not refreshed per keystroke").toBe(0);
    // One card per keystroke: the one being typed. Before the fix this was one
    // per hand edit on the page, plus one, per keystroke.
    expect(counts.upsert, "card repaints for " + TYPED.length + " keystrokes").toBeLessThanOrEqual(
      TYPED.length * 2
    );

    // Repainting only the typed card must still keep that card current while
    // typing, before any commit.
    const drawn = await page.evaluate(
      (want) => window.__laheEdits.rowsInPane("active").some((row) => row.text.indexOf(want) !== -1),
      TYPED
    );
    expect(drawn, "the typed card shows the typed words while typing").toBe(true);

    await commitEdit(page);
    const rows = await page.evaluate(() => window.__laheEdits.rowCount());
    expect(rows, "five hand-edit rows after the commit").toBe(5);
  });
});

function server(pages) {
  return pages.urlFor(FIXTURE) + "?review=typing-cost";
}
