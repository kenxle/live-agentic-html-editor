/*
 * read-when: Changing lahe status, or when it reports the wrong open items or page connection.
 */

import { createReader } from "../../server/library/reader.ts";
import { drainLine as oneDrainLine } from "../status/drain-line.ts";
import { printedPort } from "../status/drain.ts";
import { describer } from "../status/library-requests.ts";
import { installLines as installed, pagesLines as pages } from "../status/machine-lines.ts";
import { servedAt, sitePages as sitePagesOf } from "../status/served-at.ts";
import { serviceFile } from "../status/service-list.ts";

export * from "./status.ts";
export { isUnansweredReady } from "../../domain/item-status.ts";
export { leanValue } from "../status/drain-line.ts";
export { summaryNeeded } from "../status/drain.ts";
export { lastItemAt } from "../status/open-items.ts";
export { servedLine as servedViaLine } from "../status/served-at.ts";
export { excerpt, livenessLine, PAGE_TEXT_LABEL } from "../status/status-text.ts";

// What the tests written for the CommonJS command read. The finishing slice
// sends them to the modules in src/cli/status/.

export function drainLine(where, item, asDrain, takenOverAt) {
  const placed = where.page ? Object.assign({ page: where.page }, item) : item;
  return oneDrainLine(where.review, placed, { drain: !!asDrain, takenOverAt: takenOverAt || null });
}

export function sitePages(dir, ready) {
  return { tools: sitePagesOf(dir, printedPort(ready)) };
}

export function servedVia(dir, review, tools) {
  const meta = { target_paths: review.targets, source_path: review.source, notes: review.notes };
  return servedAt(meta, review.session, tools.tools);
}

function seenAs(running, silent) {
  if (silent) return "silent";
  return running ? "up" : "none";
}

export function pagesLines(ready, running, silent) {
  return pages(ready, seenAs(running, silent));
}

export function installLines(dir, ready, running) {
  return installed(dir, ready, seenAs(running, false));
}

export function readerDescriber(dir, nowMs) {
  return describer(dir, nowMs, () => createReader({ dir, pages: sitePagesOf(dir, printedPort(serviceFile(dir))) }));
}
