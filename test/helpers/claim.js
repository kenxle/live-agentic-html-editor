/*
read-when: A test has to hold the review before it types, comments or opens a card.
*/

// Holding the review in a test window.
//
// A page boots before the helper has said who holds the review, and until then
// it does not say it is read-only. A test that looks once, straight after boot,
// goes on in a window that is refused a moment later: its comment box closes, or
// what it reads is never posted. `lockState().checked` is not the answer either:
// it is true once the browser's own lock is held, before the helper is asked.

"use strict";

const { pollPage } = require("./poll");

/** Wait for the answer to this window's claim, or for there being no helper to give one. */
async function claimDecided(page) {
  await pollPage(
    page,
    () => {
      const sync = window.__lahe.handle.sync;
      return sync.status().readOnly === true || typeof sync.lockState().serverGranted === "boolean";
    },
    undefined,
    { message: "the helper to say who holds the review", timeoutMs: 20000 }
  );
}

/** This window holds the review: at once, or through the takeover a reviewer presses. */
async function claimReview(page) {
  await claimDecided(page);
  if (!(await page.evaluate(() => window.__lahe.handle.sync.status().readOnly))) return;
  await page.evaluate(() => window.__lahe.handle.sync.takeover());
  await pollPage(page, () => window.__lahe.handle.sync.status().readOnly === false, undefined, {
    message: "this window to take over the review"
  });
}

module.exports = { claimDecided, claimReview };
