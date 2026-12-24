/*
read-when: Changing how a handled edit that a later build took back is treated, or when it reopens.
*/

// A handled hand edit stays handled when a later build takes it back out.
//
// Spec docs/features/20261011.01_stuck_replayed_blocks/01_spec_flag_dont_hold.md,
// requirement 2. After the agent answers handled, the page is the file. The
// check used to reopen an edit whose words had gone and whose original text
// was back, and replay then wrote the reviewer's words back onto the page. If
// the reviewer wants the change again, they edit or comment again, as in any
// document. Nothing is reopened, nothing is written, and nobody is woken.
//
// Nothing here is simulated: it is the real `lahe review` walk, so the session,
// the helper, the static server, the injected script line, the reply file and
// the wake feed are all the real ones. The agent's whole API is still one
// appended JSON line, and the "sweep" is a rewrite of the source file, which is
// what a sweep actually is.
//
// Three shapes, all left alone:
//
//   revert     the after text is gone and the before text is back
//   rewrite    the after text is gone and the before text is not back
//   its way    the agent rendered the edit as two blocks, so the after is not
//              on the page as one block and the before is (the 2026-09-10 loop)

"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const { test, expect, pollPage, pollUntil, placeCaret, claimReview } = require("../helpers");
const { stopTempHelpers } = require("../helpers/temp_helpers.js");
const { onFreePort } = require("../helpers/free_port.js");

const REPO_ROOT = path.join(__dirname, "..", "..");
const CLI = path.join(REPO_ROOT, "bin", "lahe.js");

// One walk, one helper, one session. Serial because the whole file is one story.
test.describe.configure({ mode: "serial" });

const P_BEFORE = "The trainer writes the plan every week.";
const P_AFTER = "The trainer writes the plan each week.";
const Q_BEFORE = "Runners come back too fast after a layoff.";
const Q_AFTER = "Runners come back too fast after a break.";
// Neither the before text nor the after text: the passage genuinely moved on.
// The reviewer's later edit of the same block, refused and sent back.
const Q_AGAIN = "Runners come back too fast after a long break.";
const Q_REWRITTEN = "Coming back from time off is where most training plans fall apart.";
// The third block is the loop's block. The reviewer retypes it as one thing and
// the agent renders it as another, which is what made the check and the agent
// answer each other thirteen times.
const R_BEFORE = "Warm up before every session.";
const R_AFTER = "Warm up before every session. Five minutes of easy jogging is enough.";
// What the agent actually did: it kept the block as the reviewer found it and
// wrote the added sentence as its own paragraph. A legitimate rendering, and
// the one the reviewer wanted, but the record's after text is now nowhere on
// the page as one block while its before text is still sitting there.
const R_AS_APPLIED = "Five minutes of easy jogging is plenty.";

/** `stamps` maps a block's id to the data-lahe-id a build carries for it. */
function docHtml(p, q, scriptLine, r, extra, stamps = {}) {
  const stamp = (id) => (stamps[id] ? ' data-lahe-id="' + stamps[id] + '"' : "");
  return [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8" /><title>Steady Pace</title></head>',
    "<body>",
    "<main>",
    '<p id="p"' + stamp("p") + ">" + p + "</p>",
    '<p id="q"' + stamp("q") + ">" + q + "</p>",
    '<p id="r">' + (typeof r === "string" ? r : R_BEFORE) + "</p>",
    extra ? '<p id="extra">' + extra + "</p>" : "",
    "</main>",
    scriptLine,
    "</body>",
    "</html>",
    ""
  ].join("\n");
}

function labelled(output, label) {
  const match = new RegExp("^\\s*" + label + "\\s+(\\S+)", "m").exec(output);
  return match ? match[1] : null;
}

test.describe("a handled hand edit that a build took back out stays handled", () => {
  let world = null;

  test.beforeAll(async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-reverted-edit-"));
    const stateDir = path.join(root, "state");
    const work = path.join(root, "work");
    fs.mkdirSync(work, { recursive: true });
    const pagePath = path.join(work, "doc.html");
    fs.writeFileSync(pagePath, docHtml(P_BEFORE, Q_BEFORE, "", R_BEFORE, null));

    const env = Object.assign({}, process.env, { LAHE_STATE_DIR: stateDir });
    delete env.XDG_STATE_HOME;
    // The documented walk, run exactly as a person would type it.
    const { result: output } = await onFreePort((p) => execFileSync(process.execPath, [CLI, "review", pagePath, "--port", String(p)], {
      cwd: REPO_ROOT,
      env: env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"]
    }));

    const session = labelled(output, "session");
    const review = labelled(output, "review");
    const open = labelled(output, "open");
    expect(session, "`lahe review` printed the agent session id").toBeTruthy();
    expect(review, "`lahe review` printed the review id").toBeTruthy();
    expect(open, "`lahe review` printed the URL its own server publishes the page at").toBeTruthy();

    // NOTHING WAS WRITTEN INTO THE PAGE, and the rebuilds below put nothing
    // back. `lahe review` owns the server that answers for this file, so the
    // script line goes into the response and the reviewer's own folder keeps
    // no review id and no token. A rebuild here is what an ad hoc script does:
    // it writes the document and knows nothing about this tool.
    expect(
      fs.readFileSync(pagePath, "utf8").indexOf("data-lahe-review"),
      "the walk left the page on disk alone"
    ).toBe(-1);

    world = {
      root: root,
      stateDir: stateDir,
      pagePath: pagePath,
      env: env,
      session: session,
      review: review,
      open: open,
      reviewDir: path.join(stateDir, "reviews", review),
      wakeLog: path.join(stateDir, "agent-sessions", session, "wake.log")
    };
  });

  test.afterAll(async () => {
    if (!world) return;
    try {
      execFileSync(process.execPath, [CLI, "session", "close", world.session], {
        cwd: REPO_ROOT,
        env: world.env,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"]
      });
    } catch (err) {
      // A session that already went down is not a test failure.
    }
    // The close leaves the helper up while the page is open. Stop it.
    await stopTempHelpers(world.stateDir);
  });

  // --- what the agent does, and what a build does ---------------------------

  /** The agent's whole API: one appended JSON line. */
  function reply(itemId, rev) {
    fs.appendFileSync(
      path.join(world.reviewDir, "replies.jsonl"),
      JSON.stringify({ item: itemId, rev: rev, status: "handled", agent: "tester", files: ["doc.html"] }) + "\n"
    );
  }

  /**
   * The helper has to HOLD the revision an answer names before the answer is
   * written, or the fold refuses it as stale and the test waits forever.
   *
   * The page bumps a revision in its own store first and posts it a beat
   * later; this spec reads the revision off the page, so on a slow box the
   * reply could reach the helper ahead of the item it answers (CI, 2026-09-15,
   * run 34999057598). A real agent reads the revision from review.json, which
   * is exactly the wait this does.
   */
  async function helperHasRev(itemId, rev) {
    await pollUntil(
      () => {
        try {
          const projected = JSON.parse(fs.readFileSync(path.join(world.reviewDir, "review.json"), "utf8"));
          return projected.pages.some((page) => page.items.some((item) => item.id === itemId && item.rev === rev));
        } catch (err) {
          return false;
        }
      },
      { message: "review.json to hold " + itemId + " at rev " + rev, timeoutMs: 20000 }
    );
  }

  /** A build: the source is rewritten, and the page reloads itself off it. */
  function rebuild(p, q, r, extra, stamps) {
    fs.writeFileSync(world.pagePath, docHtml(p, q, "", r, extra, stamps));
    // The mtime is the reload signal, and a coarse-timestamp filesystem can
    // give two quick writes the same one.
    const later = new Date(Date.now() + 10000);
    fs.utimesSync(world.pagePath, later, later);
  }

  function wakeLines() {
    if (!fs.existsSync(world.wakeLog)) return [];
    return fs
      .readFileSync(world.wakeLog, "utf8")
      .split("\n")
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line));
  }

  // --- the reviewer's gesture -----------------------------------------------

  /**
   * A second test window opens on a review the first one still holds, and a
   * refused window is read-only on purpose. Pressing the real takeover is what
   * a reviewer does; nothing here weakens the claim to avoid it.
   */
  async function claim(page) {
    await claimReview(page);
  }

  /** Cmd-Shift-E, select the block, retype it, Esc. A real hand edit. */
  async function handEdit(page, blockId, text) {
    await claim(page);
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
    await page.evaluate((id) => {
      const el = document.getElementById(id);
      const range = document.createRange();
      range.selectNodeContents(el);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    }, blockId);
    await page.keyboard.type(text, { delay: 5 });
    await page.keyboard.press("Escape");
    await pollPage(page, () => window.__lahe.isEditing() === false, undefined, {
      message: "Esc to commit the hand edit on #" + blockId
    });
  }

  /** The revert check having RUN on this load. The check is once per load. */
  async function checkRan(page) {
    await pollPage(page, () => window.__lahe.counters.revertChecks >= 1, undefined, {
      message: "the revert check to run once the settling window closes",
      timeoutMs: 20000
    });
  }

  async function booted(page) {
    await pollPage(page, () => !!(window.__lahe && window.__lahe.booted), undefined, {
      message: "the layer to boot from its own script tag",
      timeoutMs: 20000
    });
    // A LAHE reload now waits for the reviewer to be still (see INTERACTION_BUSY_MS
    // in index.js: a card must not vanish out from in front of someone reading
    // it). This suite types and clicks and then expects a reload, so it shortens
    // that window rather than sitting out ten real seconds per test.
    await page.evaluate(() => window.__lahe.interactionBusy(50));
  }

  function itemState(page, itemId) {
    return page.evaluate((id) => {
      const found = window.__lahe.items().find((item) => item.id === id);
      return found ? { state: found.state, note: found.note, rev: found.rev } : null;
    }, itemId);
  }

  /** Land one hand edit, have the agent apply it to the source and answer it. */
  async function handledEdit(page, blockId, after, p, q) {
    await handEdit(page, blockId, after);
    await pollPage(
      page,
      (text) => !!window.__lahe.items().find((item) => item.kind === "edit" && item.after === text),
      after,
      { message: "the hand edit on #" + blockId + " to land as a ready record" }
    );
    const made = await page.evaluate((text) => {
      const found = window.__lahe.items().find((item) => item.kind === "edit" && item.after === text);
      return { id: found.id, rev: found.rev };
    }, after);

    // What the agent does: put the change in the source, the block's
    // data-lahe-id with it, rebuild, then answer. Without the stamp, any load
    // that sees this build with the answer in hand reopens the item, by design.
    const stamp = await page.evaluate((id) => document.getElementById(id).getAttribute("data-lahe-id"), blockId);
    expect(stamp, "the hand edit stamped #" + blockId).toBeTruthy();
    rebuild(p, q, undefined, undefined, { [blockId]: stamp });
    await helperHasRev(made.id, made.rev);
    reply(made.id, made.rev);
    await pollPage(
      page,
      (id) => {
        const found = window.__lahe.items().find((item) => item.id === id);
        return !!found && found.state === "handled";
      },
      made.id,
      { message: "the agent's reply to fold and move the item to Done", timeoutMs: 20000 }
    );
    return made;
  }

  test("a sweep that puts the original text back leaves the item handled and the page showing the file", async ({ page }) => {
    await page.goto(world.open);
    await booted(page);

    const made = await handledEdit(page, "p", P_AFTER, P_AFTER, Q_BEFORE);
    await checkRan(page);
    expect((await itemState(page, made.id)).state, "a handled edit still on the page stays handled").toBe("handled");

    const before = wakeLines().length;

    // The sweep: a doc-wide change for some other item takes the hand-edited
    // line back out and the original wording is what is left.
    rebuild(P_BEFORE, Q_BEFORE);
    await pollPage(page, (text) => document.querySelector("#p").textContent === text, P_BEFORE, {
      message: "the page to reload itself onto the reverted file",
      timeoutMs: 20000
    });
    await booted(page);
    await checkRan(page);

    expect(await page.evaluate(() => window.__lahe.counters.revertReopens), "the check reopened nothing").toBe(0);
    const after = await itemState(page, made.id);
    expect(after.state, "the card stays handled").toBe("handled");
    expect(after.rev, "and no reopen bumped its rev").toBe(made.rev);
    expect(String(after.note || ""), "and nothing was added to it").not.toContain("Reopened by the page check");
    expect(await page.evaluate(() => document.querySelector("#p").textContent), "the page shows the file").toBe(P_BEFORE);
    expect(await page.evaluate(() => window.__lahe.handle.doneTab().rowCount()), "the card is still in Done").toBe(1);
    expect(wakeLines().length, "and nobody was woken").toBe(before);
  });

  test("a rebuild that genuinely rewrites the passage does not reopen anything", async ({ page }) => {
    await page.goto(world.open);
    await booted(page);

    const made = await handledEdit(page, "q", Q_AFTER, P_BEFORE, Q_AFTER);
    const before = wakeLines().length;

    // The passage is rewritten: the reviewer's wording is gone, and so is the
    // text it replaced. That is a document moving on, not a revert.
    rebuild(P_BEFORE, Q_REWRITTEN);
    await pollPage(page, (text) => document.querySelector("#q").textContent === text, Q_REWRITTEN, {
      message: "the page to reload itself onto the rewritten file",
      timeoutMs: 20000
    });
    await booted(page);

    // The check RAN on this load and chose to reopen nothing, which is a real
    // result rather than a wait that happened to expire quietly.
    await checkRan(page);
    const reopens = await page.evaluate(() => window.__lahe.counters.revertReopens);
    expect(reopens, "the check reopened nothing on this load").toBe(0);
    const after = await itemState(page, made.id);
    expect(after.state, "a rewritten passage leaves the handled item alone").toBe("handled");
    expect(wakeLines().length, "and nobody was woken for it").toBe(before);
  });

  // -------------------------------------------------------------------------
  // The 2026-09-10 shape
  // -------------------------------------------------------------------------
  //
  // On 2026-09-10 (review rbbe2de599404) the check and the agent answered each
  // other for thirty six minutes. The reviewer split a list item in two and
  // added a sentence; the agent rendered it as a separate item, which was a
  // legitimate reading and the one the reviewer had meant. The record's after
  // text was then nowhere on the page as one block while its before text was
  // still there. Now the agent's rendering simply stands.
  test("an edit the agent rendered its own way stays handled, with nothing written back", async ({ page }) => {
    await page.goto(world.open);
    await booted(page);

    await handEdit(page, "r", R_AFTER);
    await pollPage(
      page,
      (text) => !!window.__lahe.items().find((item) => item.kind === "edit" && item.after === text),
      R_AFTER,
      { message: "the hand edit on #r to land as a ready record" }
    );
    const made = await page.evaluate((text) => {
      const found = window.__lahe.items().find((item) => item.kind === "edit" && item.after === text);
      return { id: found.id, rev: found.rev };
    }, R_AFTER);

    // The agent applies it ITS way: the block stays as it was and the added
    // sentence becomes its own paragraph. Then it answers handled.
    rebuild(P_BEFORE, Q_BEFORE, R_BEFORE, R_AS_APPLIED);
    await page.reload();
    await booted(page);
    await pollPage(page, (text) => !!document.querySelector("#extra") && document.querySelector("#extra").textContent === text, R_AS_APPLIED, {
      message: "the page to come back on the agent's rendering",
      timeoutMs: 20000
    });
    await helperHasRev(made.id, made.rev);
    reply(made.id, made.rev);
    await pollPage(
      page,
      (id) => {
        const found = window.__lahe.items().find((item) => item.id === id);
        return !!found && found.state === "handled";
      },
      made.id,
      { message: "the agent's reply to fold and move the item to Done", timeoutMs: 20000 }
    );

    const wakesBefore = wakeLines().length;
    await page.reload();
    await booted(page);
    await checkRan(page);

    expect(await page.evaluate(() => window.__lahe.counters.revertReopens), "the check reopened nothing").toBe(0);
    const settled = await itemState(page, made.id);
    expect(settled.state, "the item stays handled").toBe("handled");
    expect(settled.rev, "at the revision the agent answered").toBe(made.rev);
    const shown = await page.evaluate(() => ({ r: document.querySelector("#r").textContent, extra: document.querySelector("#extra").textContent }));
    expect(shown, "the page shows the agent's rendering, with nothing written back").toEqual({ r: R_BEFORE, extra: R_AS_APPLIED });
    const work = wakeLines()
      .slice(wakesBefore)
      .filter((line) => line.kind === "work" && line.item === made.id);
    expect(work.length, "nobody was woken").toBe(0);
  });
  // Code review, fix round: a refused edit is not on the page, so when the
  // reviewer sends it back from the card the page has to draw it again at once,
  // not on the next reload.
  test("a refused edit the reviewer sends back from its card is drawn on the page with no reload", async ({ page }) => {
    rebuild(P_BEFORE, Q_BEFORE, R_BEFORE, null);
    await page.goto(world.open);
    await booted(page);
    await pollPage(page, (text) => document.querySelector("#q").textContent === text, Q_BEFORE, {
      message: "the page to come back on the original wording",
      timeoutMs: 20000
    });

    await handEdit(page, "q", Q_AGAIN);
    await pollPage(
      page,
      (text) => !!window.__lahe.items().find((item) => item.kind === "edit" && item.after === text && item.state === "ready"),
      Q_AGAIN,
      { message: "the hand edit on #q to land as a ready record" }
    );
    const made = await page.evaluate((text) => {
      const found = window.__lahe.items().find((item) => item.kind === "edit" && item.after === text && item.state === "ready");
      return { id: found.id, rev: found.rev };
    }, Q_AGAIN);

    // The agent says no, and changes nothing in the source.
    await helperHasRev(made.id, made.rev);
    fs.appendFileSync(
      path.join(world.reviewDir, "replies.jsonl"),
      JSON.stringify({ item: made.id, rev: made.rev, status: "not_handled", agent: "tester", reason: "the plan says layoff on purpose" }) + "\n"
    );
    await pollPage(page, (id) => (window.__lahe.items().find((item) => item.id === id) || {}).state === "not_handled", made.id, {
      message: "the refusal to fold",
      timeoutMs: 20000
    });
    await page.reload();
    await booted(page);
    await checkRan(page);
    expect(await page.evaluate(() => document.querySelector("#q").textContent), "a refused edit is not on the page").toBe(Q_BEFORE);

    // The reviewer answers from the card. No reload after this.
    await claim(page);
    const sent = await page.evaluate((id) => window.__lahe.handle.doneTab().followUp(id, "Please make this change anyway."), made.id);
    expect(sent.state, "the answer puts it back in front of the agent").toBe("ready");
    await pollPage(page, (text) => document.querySelector("#q").textContent === text, Q_AGAIN, {
      message: "replay to draw the edit again without a reload",
      timeoutMs: 10000
    });
  });
});
