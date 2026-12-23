/*
read-when: Changing how the rail repaints, or when a card with focus is rebuilt and loses typed text.
*/

// Ranked test 12: a focused card is never re-created.
//
// Node identity, activeElement, and the typed characters, all intact through
// twenty repaints. This is the law 1B owns (D10, the rail), and it is the
// single largest in-page revert mechanism in the tool being replaced: a rail
// that rebuilds every card on every change destroys a half-reworded comment,
// because a removed node never fires blur.
//
// What makes this test non-vacuous, and how to check that it still is: change
// overlay.js's upsertCard to build a fresh card node on the update path (rather
// than mutating the one that exists) and this test fails on the node identity
// assertion. The demonstration is pasted in 1b_builder_notes.md.

"use strict";

const path = require("node:path");
const { test, expect, startStaticServer, forceRepaints, pollPage } = require("../helpers");

const REPO_ROOT = path.join(__dirname, "..", "..");
const REPAINTS = 20;
const SENTENCE = "This paragraph should name the client, not the plan.";

test.describe("the rail updates in place", () => {
  let server;

  test.beforeAll(async () => {
    server = await startStaticServer({ root: REPO_ROOT, label: "repo" });
  });

  test.afterAll(async () => {
    await server.close();
  });

  test("a focused card survives twenty repaints with its node, focus and text intact", async ({ page }) => {
    await page.goto(server.urlFor("test/fixtures/rail.html"));

    const opened = await page.evaluate(() => window.__laheRail.openCard());
    expect(opened.id).toBeTruthy();

    // Typed with real key events, because the whole mechanism under test lives
    // between a keystroke and a repaint.
    await page.keyboard.type(SENTENCE.slice(0, 20), { delay: 10 });

    const before = await page.evaluate((id) => window.__laheRail.activeInfo(), opened.id);
    expect(before.cardId).toBe(opened.id);
    expect(before.isCardInput).toBe(true);

    await forceRepaints(page, REPAINTS, { target: '[data-repaint-target="live"]' });

    // Still typing AFTER the repaints, into the same box, with no re-focus:
    // a re-created node would have swallowed the rest of the sentence.
    await page.keyboard.type(SENTENCE.slice(20), { delay: 10 });

    const after = await page.evaluate((id) => {
      return {
        sameNode: window.__laheRail.sameCardNode(id),
        active: window.__laheRail.activeInfo(),
        text: window.__laheRail.cardText(id),
        stored: window.__laheRail.storedText(id)
      };
    }, opened.id);

    expect(after.sameNode, "the card node is the one the reviewer started typing into").toBe(true);
    expect(after.active.cardId, "focus never left the card").toBe(opened.id);
    expect(after.active.isCardInput).toBe(true);
    expect(after.active.selectionStart, "the caret is at the end of what was typed").toBe(SENTENCE.length);
    expect(after.text).toBe(SENTENCE);
    expect(after.stored, "every keystroke reached browser storage").toBe(SENTENCE);

    // The positive control: the repaint engine really ran, so this is not a
    // test passed by a page that never repainted.
    const repaints = await page.evaluate(() => window.__lahe.counters.repaints);
    expect(repaints).toBeGreaterThanOrEqual(REPAINTS);
  });

  test("a card that holds focus refuses to be removed", async ({ page }) => {
    await page.goto(server.urlFor("test/fixtures/rail.html"));
    const opened = await page.evaluate(() => window.__laheRail.openCard());
    await page.keyboard.type("half a thought", { delay: 10 });

    const removed = await page.evaluate((id) => {
      const rail = window.__laheRail;
      return { refused: rail.removeCard(id), stillThere: rail.cardIds().indexOf(id) !== -1 };
    }, opened.id);

    expect(removed.refused, "removeCard tells the caller no rather than dropping the box").toBe(false);
    expect(removed.stillThere).toBe(true);
  });

  test("the collapsed pill never overlaps the open rail", async ({ page }) => {
    await page.goto(server.urlFor("test/fixtures/rail.html"));

    const open = await page.evaluate(() => window.__laheRail.geometry());
    expect(open.railVisible).toBe(true);
    expect(open.pillVisible, "with the rail open there is no pill to overlap it").toBe(false);

    await page.evaluate(() => window.__laheRail.collapse(true));
    await pollPage(page, () => window.__laheRail.geometry().pillVisible === true, undefined, {
      message: "the collapsed pill to be on screen"
    });
    const collapsed = await page.evaluate(() => window.__laheRail.geometry());
    expect(collapsed.railVisible).toBe(false);
    expect(collapsed.overlap, "pill and rail are never both on screen").toBe(false);
  });

  test("collapse and expansion persist per review across remounts and full reloads", async ({ page }) => {
    const url = server.urlFor("test/fixtures/rail.html") + "?review=collapse-reload-review";
    await page.goto(url);

    expect(await page.evaluate(() => window.__laheRail.isCollapsed()), "a new review starts open").toBe(false);

    await page.evaluate(() => window.__laheRail.collapse(true));
    expect(await page.evaluate(() => window.__laheRail.remount()), "the rail remounted").toBe(true);
    expect(await page.evaluate(() => window.__laheRail.isCollapsed()), "a remount keeps it collapsed").toBe(true);

    await page.reload();
    await pollPage(page, () => !!window.__laheRail, undefined, { message: "the rail to boot after reload" });
    expect(await page.evaluate(() => window.__laheRail.isCollapsed()), "a full reload keeps it collapsed").toBe(true);

    await page.evaluate(() => window.__laheRail.collapse(false));
    await page.reload();
    await pollPage(page, () => !!window.__laheRail, undefined, { message: "the rail to boot after expansion" });
    expect(await page.evaluate(() => window.__laheRail.isCollapsed()), "pill expansion persists too").toBe(false);
  });

  test("a refusal expands transiently without erasing the collapsed preference", async ({ page }) => {
    const url = server.urlFor("test/fixtures/rail.html") + "?review=refusal-collapse-review";
    await page.goto(url);
    await page.evaluate(() => window.__laheRail.collapse(true));

    await page.evaluate(() => window.__laheRail.showRefusal("Held by another window."));
    expect(await page.evaluate(() => window.__laheRail.isCollapsed()), "the refusal is visible in an open rail").toBe(
      false
    );

    await page.evaluate(() => window.__laheRail.hideRefusal());
    expect(await page.evaluate(() => window.__laheRail.isCollapsed()), "closing it restores the user's choice").toBe(
      true
    );

    await page.reload();
    await pollPage(page, () => !!window.__laheRail, undefined, { message: "the rail to boot after the refusal" });
    expect(
      await page.evaluate(() => window.__laheRail.isCollapsed()),
      "the forced expansion never overwrote browser storage"
    ).toBe(true);
  });

  test("a refusal because the helper is older hides Review here instead; a refusal by another window keeps it", async ({ page }) => {
    const url = server.urlFor("test/fixtures/rail.html") + "?review=refusal-contract-review";
    await page.goto(url);

    await page.evaluate(() => window.__laheRail.showRefusal("Held by another window.", "holder"));
    expect(await page.evaluate(() => window.__laheRail.refusalButton()), "another window: the button offers the takeover").toMatchObject({
      visible: true,
      label: "Review here instead"
    });
    await page.evaluate(() => window.__laheRail.hideRefusal());

    await page.evaluate(() => window.__laheRail.showRefusal("The helper is older than this page.", "contract"));
    expect(await page.evaluate(() => window.__laheRail.refusalShown()), "the panel is up").toBe(true);
    expect(await page.evaluate(() => window.__laheRail.refusalButton()), "an older helper: taking the review over cannot help").toMatchObject({
      visible: false
    });

    // The next refusal, of the other kind, gets its button back.
    await page.evaluate(() => window.__laheRail.hideRefusal());
    await page.evaluate(() => window.__laheRail.showRefusal("Held by another window.", "holder"));
    expect((await page.evaluate(() => window.__laheRail.refusalButton())).visible).toBe(true);
  });

  test("the box being typed in keeps its node, words, caret and focus through 200 mixed refreshes", async ({ page }) => {
    await page.goto(server.urlFor("test/fixtures/edits-tab-doc.html") + "?review=box-kept");
    await pollPage(page, () => !!window.__laheEdits && !!window.__laheEdits.rail, undefined, { message: "the real boot" });
    const kept = await page.evaluate(async () => {
      const rail = window.__laheEdits.rail;
      const make = (n) =>
        Object.assign(LAHE.record.newItem({ kind: "comment", state: "ready", note: "Card " + n, page_origin: location.origin, page_path: location.pathname }), {
          created_at: new Date(Date.UTC(2026, 0, 28 - n)).toISOString(),
          updated_at: new Date(Date.UTC(2026, 0, 28 - n)).toISOString()
        });
      const items = Array.from({ length: 24 }, (unused, n) => make(n));
      items.forEach((item) => rail.upsertCard(item));
      const mine = items[15];
      const box = document.createElement("textarea");
      rail.attachCardNode(mine.id, box);
      box.focus();
      box.value = "half a thought, still going";
      box.setSelectionRange(4, 11);
      const pane = rail.tabBody("active");
      pane.scrollTop = 300;
      const scroll = pane.scrollTop;
      let blurs = 0;
      box.addEventListener("blur", () => (blurs += 1));
      const steps = [
        () => rail.upsertCard({ ...mine, note: box.value, updated_at: new Date().toISOString() }),
        () => rail.batchCards(() => items.forEach((item) => rail.upsertCard({ ...item }))),
        () => rail.setStatusLine(["stored", "kept_locally", "kept_unconfirmed"][Math.floor(Math.random() * 3)]),
        () => rail.setAgentLiveness({ state: "waiting", listening: true, oldest_unanswered_at: mine.updated_at }),
        () => rail.setCardNotice(mine.id, "Kept."),
        () => rail.setCardNotice(mine.id, null),
        () => rail.setAgentMessage(mine.id, { status: "question", agent: "claude", text: "Which one?" }),
        () => rail.setCardState(mine.id, "handled"),
        () => rail.setCardState(mine.id, "ready"),
        () => rail.setTabNewCount("done", 2),
        () => rail.refreshScheme(),
        () => rail.removeCard(mine.id)
      ];
      for (let i = 0; i < 200; i += 1) {
        steps[i % steps.length]();
        if (i % 20 === 0) await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      return {
        same: rail.cardBody(mine.id).contains(box) && box.isConnected,
        focused: box.getRootNode().activeElement === box,
        words: box.value,
        caret: [box.selectionStart, box.selectionEnd],
        blurs,
        moved: Math.abs(pane.scrollTop - scroll)
      };
    });
    expect(kept).toEqual({ same: true, focused: true, words: "half a thought, still going", caret: [4, 11], blurs: 0, moved: expect.any(Number) });
  });

  // A press is a press and a release with frames between them. The box's card is
  // the newest the moment something is typed in it, so it is due at the top of
  // the pane and waits for the focus to leave. The press on a button is what
  // takes the focus, so a card that moved then would leave from under the
  // pointer and no browser would send the click.
  for (const [where, pressed] of [["the same card", "low"], ["a card the move would shift", "other"]]) {
    test("a press on a button in " + where + " lands, and the waiting card moves after it", async ({ page }) => {
      await page.goto(server.urlFor("test/fixtures/edits-tab-doc.html") + "?review=press-" + pressed);
      await pollPage(page, () => !!window.__laheEdits && !!window.__laheEdits.rail, undefined, { message: "the real boot" });
      const ids = await page.evaluate(() => {
        const rail = window.__laheEdits.rail;
        window.__pressed = [];
        return Array.from({ length: 6 }, (unused, i) => {
          const at = new Date(Date.UTC(2026, 0, 20 - i)).toISOString();
          const item = Object.assign(
            LAHE.record.newItem({ kind: "comment", state: "ready", note: "Card " + i, page_origin: location.origin, page_path: location.pathname }),
            { created_at: at, updated_at: at }
          );
          const row = document.createElement("div");
          const box = document.createElement("textarea");
          const button = document.createElement("button");
          button.textContent = "Press " + i;
          button.addEventListener("click", () => window.__pressed.push(item.id));
          box.addEventListener("input", () => {
            rail.upsertCard(Object.assign({}, item, { note: box.value, updated_at: new Date().toISOString() }));
          });
          row.append(box, button);
          rail.upsertCard(item);
          rail.attachCardNode(item.id, row);
          return item.id;
        });
      });
      const spot = (id, tag) =>
        page.evaluate(
          ([card, name]) => {
            const node = window.__laheEdits.rail.cardNode(card).querySelector(name === "button" ? ".card__body button" : name);
            node.scrollIntoView({ block: "center" });
            const box = node.getBoundingClientRect();
            return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
          },
          [id, tag]
        );
      const order = () =>
        page.evaluate(() =>
          [...window.__laheEdits.rail.tabBody("active").querySelectorAll("[data-card-id]")].map((node) => node.getAttribute("data-card-id"))
        );
      const low = ids[3];
      const target = pressed === "low" ? low : ids[1];
      const box = await spot(low, "textarea");
      await page.mouse.click(box.x, box.y);
      await page.keyboard.type("newer", { delay: 5 });
      expect(await page.evaluate((id) => window.__laheEdits.rail.holdsFocus(id), low)).toBe(true);
      expect((await order()).indexOf(low), "the card waits where it was").toBe(3);

      const at = await spot(target, "button");
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      expect((await order()).indexOf(low), "no card moves while the press is down").toBe(3);
      await page.mouse.up();

      expect(await page.evaluate(() => window.__pressed), "the button heard its click").toEqual([target]);
      await page.evaluate(() => document.activeElement && document.activeElement.blur());
      await page.evaluate((id) => {
        const rail = window.__laheEdits.rail;
        if (rail.holdsFocus(id)) rail.releaseFocus();
      }, low);
      await pollPage(page, (id) => window.__laheEdits.rail.tabBody("active").querySelector("[data-card-id]").getAttribute("data-card-id") === id, low, {
        message: "the waiting card to move to the top once the press is over"
      });
    });
  }
});
