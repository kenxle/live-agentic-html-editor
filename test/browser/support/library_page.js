/*
read-when: Opening the Library page in a browser spec, or when a spec hangs in page.goto on the Library in Firefox only.
*/

// Open the Library when the browser driver may miss that it opened.
//
// The Library sends Cross-Origin-Opener-Policy: same-origin, so a browser moves
// it to another process as it loads. Playwright's Firefox (1.62.1, build 1538)
// sometimes never hears that the move happened. The page loads, its script runs
// and its list is drawn, but page.goto and page.waitForURL never answer,
// page.url() still says the address before, and a wait for something to be
// visible fails with the thing on screen. A bare page with only that header does
// the same, and a bare page without it never does. The measurements are in
// docs/features/20261112.01_typescript_migration/slices/browser-failures.md.
//
// So the page itself is asked whether the Library is there. Only when it is, and
// the driver still has the old address, does a reload bring the driver back in
// step: the process is already the right one, so nothing moves. The list is
// always drawn by the first load, so a Library that a link or an address cannot
// open still fails.

"use strict";

const { pollUntil } = require("../../helpers/poll");

// How long the driver gets to report a move the page has already made. It only
// decides when to reload, never whether a test passes.
const DRIVER_CATCHES_UP_MS = 2000;

/**
 * Asked again each time: a page.waitForFunction begun before the move is lost
 * with it. Under waitUntil "commit" the page's own script has not run yet, so
 * its search box stands for it.
 */
function shownAt(page, url, waitUntil) {
  const early = waitUntil === "commit";
  return pollUntil(
    () =>
      page
        .evaluate(
          ([want, soon]) =>
            location.href === want &&
            (soon
              ? !!document.querySelector("#lahe-catalog-search")
              : document.readyState === "complete" && !!document.querySelector("#lahe-catalog-main .lib-section")),
          [url, early]
        )
        // The document that was asked got replaced while it answered.
        .catch(() => false),
    { message: "the Library to show at " + url, timeoutMs: 30000 }
  );
}

/** Reload if the driver never heard of a move the page has made. */
async function catchUp(page, url, waitUntil) {
  try {
    await pollUntil(() => page.url() === url, { message: "the driver to catch up", timeoutMs: DRIVER_CATCHES_UP_MS });
  } catch (err) {
    await page.reload({ waitUntil: waitUntil });
  }
}

/** The Library is opening in `page` some other way than goto: a link, a new tab. */
async function libraryOpened(page, url) {
  await shownAt(page, url, "load");
  await catchUp(page, url, "load");
}

/** waitUntil is "load", or "commit" for a page whose script the test is holding. */
async function gotoLibrary(page, url, waitUntil = "load") {
  const answered = page.goto(url, { waitUntil: waitUntil });
  const shown = shownAt(page, url, waitUntil);
  // The one that loses the race may still end in an error later.
  answered.catch(() => {});
  shown.catch(() => {});
  // goto comes first on a page that opened normally, and on one that was refused.
  await Promise.race([answered, shown]);
  await catchUp(page, url, waitUntil);
}

/**
 * Wait for the first heading of a tab the Library opened to read `text`.
 *
 * The tab leaves the Library's process on its way to the document, and the same
 * driver can lose hold of it there: a locator then never answers, not even at
 * its own time limit, while page.evaluate still does.
 */
function openedTabHeading(tab, text) {
  const heading = () => {
    const first = document.querySelector("h1");
    return first ? first.textContent.trim() : null;
  };
  return pollUntil(async () => (await tab.evaluate(heading).catch(() => null)) === text, {
    message: "the opened tab's heading to read " + JSON.stringify(text),
    describe: () => tab.evaluate(heading)
  });
}

module.exports = { gotoLibrary, libraryOpened, openedTabHeading };
