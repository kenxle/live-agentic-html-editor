/*
 * read-when: Changing src/browser/review-layer/review/export.ts, or when one of these tests fails.
 * not-for: The buttons, clipboard and download in a browser; see test/browser/copy_export.spec.js.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { recordsFromBody, unionById } from "../../../../../src/browser/review-layer/review/export-source.ts";
import {
  SCOPE,
  SLICE_LABEL,
  configure,
  createExport,
  exportRecords,
  filenameFor,
  renderReviewText
} from "../../../../../src/browser/review-layer/review/export.ts";
import type { ProbeFetch, ProbeRequest } from "../../../../../src/browser/review-layer/review/export-source.ts";
import type { DownloadAnchor, ExportDocument, ExportOptions, ExportWindow, Exporter } from "../../../../../src/browser/review-layer/review/export.ts";
import { DEFAULT_SERVER_ORIGIN } from "../../../../../src/contract/server-address.ts";
import type { Failure } from "../../../../../src/contract/failures.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { renderText } from "../../../../../src/domain/review-text.ts";
import { createFixtures } from "../../../../support/data/record-fixtures.ts";

const REVIEW = "rev_export";
const fixtures = createFixtures({ seed: "b1-export" });

export function domTypesFit(): Exporter {
  return createExport<HTMLAnchorElement>({ review: REVIEW, document, window });
}

function records(n: number): Item[] {
  return fixtures.manyEdits(n);
}

interface Anchor extends DownloadAnchor<Anchor> {
  parentNode: { removeChild(child: Anchor): void } | null;
}

interface Page {
  readonly document: ExportDocument<Anchor>;
  readonly window: ExportWindow;
  readonly log: string[];
  readonly clicked: Anchor[];
  readonly blobs: { parts: string[]; type: string }[];
  readonly timers: { run: () => void; ms: number; cleared: boolean }[];
}

function fakePage(title = "Notes"): Page {
  const log: string[] = [];
  const clicked: Anchor[] = [];
  const blobs: { parts: string[]; type: string }[] = [];
  const timers: { run: () => void; ms: number; cleared: boolean }[] = [];
  const body = {
    appendChild(child: Anchor) {
      log.push("append");
      child.parentNode = {
        removeChild: (gone) => {
          log.push("remove");
          gone.parentNode = null;
        }
      };
    }
  };
  const doc: ExportDocument<Anchor> = {
    title,
    body,
    documentElement: body,
    createElement() {
      const made: Anchor = {
        href: "",
        download: "",
        rel: "",
        style: { display: "" },
        parentNode: null,
        click: () => {
          log.push("click");
          clicked.push(made);
        }
      };
      return made;
    }
  };
  class FakeBlob extends Blob {
    constructor(parts: string[], options: { type: string }) {
      super(parts, options);
      blobs.push({ parts, type: options.type });
    }
  }
  const win: ExportWindow = {
    setTimeout(run, ms) {
      timers.push({ run, ms, cleared: false });
      return timers.length;
    },
    clearTimeout(id) {
      const timer = timers[id - 1];
      if (timer) timer.cleared = true;
    },
    URL: {
      createObjectURL: () => "blob:one",
      revokeObjectURL: (url) => log.push("revoke " + url)
    },
    Blob: FakeBlob
  };
  return { document: doc, window: win, log, clicked, blobs, timers };
}

function answering(status: number, body: unknown = {}, seen: [string, ProbeRequest][] = []): ProbeFetch {
  return (url, request) => {
    seen.push([url, request]);
    return Promise.resolve({ status, json: () => Promise.resolve(body) });
  };
}

const refusing: ProbeFetch = () => Promise.reject(new Error("connection refused"));

function make(extra: Partial<ExportOptions<Anchor>> = {}): { exporter: Exporter; chips: Failure[]; written: string[] } {
  const chips: Failure[] = [];
  const written: string[] = [];
  const exporter = createExport<Anchor>({
    review: REVIEW,
    records: () => records(2),
    fetch: refusing,
    window: null,
    document: null,
    clipboard: {
      writeText: (text) => {
        written.push(text);
        return Promise.resolve();
      }
    },
    rail: { failures: { add: (failure) => chips.push(failure) } },
    ...extra
  });
  return { exporter, chips, written };
}

test("the scopes and the slice label", () => {
  assert.deepEqual(SCOPE, { FULL: "full", SLICE: "slice" });
  assert.equal(
    SLICE_LABEL,
    "This is this page's slice of the review: the items this browser is holding. The local helper was not reachable, " +
      "so anything recorded on another origin, in another browser, or in another profile is not in this file."
  );
});

test("the full text is the domain's text, and the slice is the label then that text", () => {
  const list = records(2);
  const full = renderReviewText({ records: list, scope: "full", review: REVIEW, title: "Notes" });
  assert.equal(full, renderText({ id: REVIEW, items: list, title: "Notes" }));
  assert.equal(renderReviewText({ records: list, scope: "slice", review: REVIEW, title: "Notes" }), SLICE_LABEL + "\n\n" + full);
  const untitled = renderReviewText({ records: list, scope: "full", review: REVIEW, title: null });
  assert.equal(renderReviewText({ records: list, scope: "full", review: REVIEW, title: "  " }), untitled);
  assert.equal(renderReviewText({ records: list, scope: "full", review: REVIEW }), untitled);
});

test("rendering checks the records, then the scope, then the review id", () => {
  const render: unknown = renderReviewText;
  const call = (input: unknown) => (): void => {
    if (typeof render === "function") Reflect.apply(render, undefined, [input]);
  };
  assert.throws(call({}), { name: "TypeError", message: "renderReviewText: records must be an array" });
  assert.throws(call({ records: [] }), { name: "Error", message: "renderReviewText: scope must be full or slice, got undefined" });
  assert.throws(call({ records: [], scope: "whole" }), { message: "renderReviewText: scope must be full or slice, got whole" });
  assert.throws(call({ records: [], scope: "full", review: "" }), {
    name: "TypeError",
    message: "renderReviewText: a review id is required; the text names the review it came from"
  });
});

test("the file name is prefix, title, id, label, local stamp and scope mark", () => {
  const at = new Date(2026, 7, 12, 9, 5);
  assert.equal(filenameFor({ review: REVIEW, scope: "full", at }), "lahe-review-rev_export-20260812-0905.txt");
  assert.equal(
    filenameFor({ review: REVIEW, scope: "slice", label: "hand edits!", title: "  The Q3 / Plan: draft  ", at }),
    "lahe-review-The-Q3-Plan-draft-rev_export-hand-edits--20260812-0905-this-page-slice.txt"
  );
  assert.equal(filenameFor({ review: "../../etc/passwd", at }), "lahe-review-..-..-etc-passwd-20260812-0905.txt");
  assert.equal(filenameFor({ at }), "lahe-review-review-20260812-0905.txt");
});

test("a long title is cut at 40 without a trailing hyphen, and an empty safe title adds nothing", () => {
  const at = new Date(2026, 0, 2, 3, 4);
  const title = "a".repeat(39) + " bcd";
  assert.equal(filenameFor({ review: "r", title, at }), "lahe-review-" + "a".repeat(39) + "-r-20260102-0304.txt");
  assert.equal(filenameFor({ review: "r", title: "日本語", at }), "lahe-review-r-20260102-0304.txt");
  assert.equal(filenameFor({ review: "r", title: "   ", at }), "lahe-review-r-20260102-0304.txt");
});

test("records from a body must all be records", () => {
  const list = records(2);
  assert.equal(recordsFromBody({ records: list }), list);
  assert.equal(recordsFromBody({ items: list }), list);
  for (const body of [null, 7, "x", {}, { records: [] }, { items: "no" }]) assert.equal(recordsFromBody(body), null);
  assert.equal(recordsFromBody({ records: [{ id: "x", kind: "edit" }] }), null);
  assert.equal(recordsFromBody({ records: [...list, null] }), null);
});

test("union keeps local order, appends the rest, and takes a remote record only at a later rev", () => {
  const [a, b, c] = records(3);
  assert.ok(a && b && c);
  const newer = { ...a, rev: a.rev + 1 };
  const same = { ...b };
  const union = unionById([a, b], [newer, c, same]);
  assert.deepEqual(union, [newer, b, c]);
  assert.equal(union[1], b);
});

test("a content security refusal is a slice and nothing is fetched", async () => {
  const seen: [string, ProbeRequest][] = [];
  const { exporter } = make({ fetch: answering(200, {}, seen), sync: { status: () => ({ cspRefused: true }) } });
  const got = await exporter.scopeNow();
  assert.equal(got.scope, "slice");
  assert.deepEqual(got.probe, { reachable: false, via: "sync", reason: "csp_refused", status: null, body: null });
  assert.equal(seen.length, 0);
});

test("with no fetch the scope is a slice", async () => {
  const fetching = globalThis.fetch;
  Reflect.deleteProperty(globalThis, "fetch");
  try {
    const { exporter } = make({ fetch: null });
    assert.deepEqual((await exporter.scopeNow()).probe, {
      reachable: false,
      via: "no_fetch",
      reason: "no fetch here",
      status: null,
      body: null
    });
  } finally {
    globalThis.fetch = fetching;
  }
});

test("the probe asks review.read with the client and token headers", async () => {
  const seen: [string, ProbeRequest][] = [];
  const page = fakePage();
  const { exporter } = make({ review: "a b", token: "secret", fetch: answering(200, {}, seen), window: page.window });
  await exporter.scopeNow();
  const [url, request] = seen[0] ?? ["", null];
  assert.equal(url, DEFAULT_SERVER_ORIGIN + "/lahe/v1/review?review=a%20b");
  assert.equal(request?.method, "GET");
  assert.deepEqual(request.headers, { "x-lahe-client": "layer", "x-lahe-token": "secret" });
  assert.deepEqual(page.timers.map((timer) => [timer.ms, timer.cleared]), [[4000, true]]);
});

test("200 and 501 are the whole review, and any other status is a slice with the reason", async () => {
  for (const status of [200, 501]) {
    const got = await make({ fetch: answering(status, { a: 1 }) }).exporter.scopeNow();
    assert.deepEqual(got.probe, { reachable: true, via: "helper", reason: null, status, body: { a: 1 } });
    assert.equal(got.scope, "full");
  }
  const got = await make({ fetch: answering(403, {}) }).exporter.scopeNow();
  assert.equal(got.scope, "slice");
  assert.equal(got.probe.reason, "helper answered 403 for this review");
});

test("a rejected request gives its message, a body that is not JSON reads as null, and a throwing status reads as none", async () => {
  assert.equal((await make().exporter.scopeNow()).probe.reason, "connection refused");
  const bad: ProbeFetch = () => Promise.resolve({ status: 200, json: () => Promise.reject(new Error("not json")) });
  const sync = {
    status: (): never => {
      throw new Error("boom");
    }
  };
  const got = await make({ fetch: bad, sync }).exporter.scopeNow();
  assert.equal(got.scope, "full");
  assert.equal(got.probe.status, 200);
  assert.equal("body" in got.probe && got.probe.body, null);
});

test("the deadline aborts a request the helper never answers", async () => {
  const page = fakePage();
  const silent: ProbeFetch = (url, request) =>
    new Promise((resolve, reject) => {
      request.signal?.addEventListener("abort", () => {
        reject(new Error("aborted " + url));
        resolve({ status: 0, json: () => Promise.resolve(null) });
      });
    });
  const { exporter } = make({ fetch: silent, window: page.window });
  const asked = exporter.scopeNow();
  page.timers[0]?.run();
  const got = await asked;
  assert.equal(got.probe.reason, "the helper did not answer in time");
  assert.equal(got.scope, "slice");
});

test("the browser's records come from the option, else the store, and the helper's are folded in when reachable", async () => {
  const [a, b] = records(2);
  assert.ok(a && b);
  const fromStore = make({ records: null, store: { read: (id) => (id === REVIEW ? [a] : []) } });
  assert.equal((await fromStore.exporter.scopeNow()).records, 1);
  assert.equal((await make({ records: null }).exporter.scopeNow()).records, 0);
  const full = make({ records: () => [a], fetch: answering(200, { records: [b] }) });
  assert.equal((await full.exporter.scopeNow()).records, 2);
});

test("a copy writes the live text, titled, and reports it", async () => {
  const list = records(2);
  const { exporter, written } = make({ records: () => list, document: fakePage(" Notes ").document });
  assert.equal(exporter.last(), null);
  const copyReview = exporter.copyReview;
  const got = await copyReview();
  const text = renderReviewText({ records: list, scope: "slice", review: REVIEW, title: "Notes" });
  assert.deepEqual(got, { ok: true, action: "copy", scope: "slice", text, characters: text.length });
  assert.deepEqual(written, [text]);
  assert.equal(exporter.last(), got);
});

test("a copy with nowhere to write, or refused, fails with a chip", async () => {
  const none = make({ clipboard: null });
  const got = await none.exporter.copyReview();
  assert.equal(got.ok, false);
  assert.ok(!got.ok);
  assert.deepEqual(
    [got.code, got.error, got.scope],
    ["COPY_FAILED", "this browser gave the page no clipboard to write to", "slice"]
  );
  assert.equal(none.chips[0]?.code, "COPY_FAILED");
  const window = { ...fakePage().window, navigator: { clipboard: { writeText: () => Promise.reject(new Error("denied")) } } };
  const refused = make({ clipboard: null, window });
  const second = await refused.exporter.copyReview();
  assert.equal(!second.ok && second.error, "denied");
});

test("export saves a text file through a link it adds, clicks, removes and later revokes", async () => {
  const page = fakePage("Notes");
  const list = records(1);
  const { exporter } = make({ records: () => list, document: page.document, window: page.window });
  const exportReview = exporter.exportReview;
  const got = await exportReview();
  assert.ok(got.ok);
  assert.match(got.filename, /^lahe-review-Notes-rev_export-\d{8}-\d{4}-this-page-slice\.txt$/);
  assert.deepEqual(page.blobs, [{ parts: [got.text], type: "text/plain;charset=utf-8" }]);
  const anchor = page.clicked[0];
  assert.ok(anchor);
  assert.deepEqual(
    [anchor.href, anchor.download, anchor.rel, anchor.style.display],
    ["blob:one", got.filename, "noopener", "none"]
  );
  assert.deepEqual(page.log, ["append", "click", "remove"]);
  page.timers[page.timers.length - 1]?.run();
  assert.deepEqual(page.log, ["append", "click", "remove", "revoke blob:one"]);
  assert.equal(page.timers[page.timers.length - 1]?.ms, 0);
});

test("copy and export of the same records are the same bytes", async () => {
  const page = fakePage("Same");
  const list = records(3);
  const { exporter } = make({ records: () => list, document: page.document, window: page.window });
  const copied = await exporter.copyReview();
  const saved = await exporter.exportReview();
  assert.ok(copied.ok && saved.ok);
  assert.equal(copied.text, saved.text);
  assert.ok(copied.text.includes("Same"));
});

test("an export with no page, or no way to make a file, fails with a chip", async () => {
  const none = make();
  const got = await none.exporter.exportReview();
  assert.ok(!got.ok);
  assert.equal(got.error, "export: there is no page here to download from");
  assert.equal(got.code, "EXPORT_FAILED");
  assert.ok(got.text !== null && got.filename !== null);
  assert.equal(none.chips[0]?.code, "EXPORT_FAILED");
  const page = fakePage();
  const window = { setTimeout: page.window.setTimeout.bind(page.window), clearTimeout: page.window.clearTimeout.bind(page.window), URL: undefined };
  const broken: ExportWindow = Object.assign(window, { URL: { createObjectURL: undefined } });
  const second = await make({ document: page.document, window: broken }).exporter.exportReview();
  assert.equal(!second.ok && second.error, "this browser gave the page no way to save a file");
});

test("the list export renders the caller's records, with a given or live scope and name", async () => {
  const list = records(2);
  const page = fakePage("");
  const { exporter } = make({ fetch: answering(200), document: page.document, window: page.window });
  const named = await exporter.exportRecords(list, { scope: "slice", filename: "mine.txt" });
  assert.deepEqual(named, {
    ok: true,
    action: "export_records",
    scope: "slice",
    text: renderReviewText({ records: list, scope: "slice", review: REVIEW }),
    filename: "mine.txt"
  });
  assert.equal(page.clicked[0]?.download, "mine.txt");
  const live = await exporter.exportRecords(list, { download: false, label: "hand-edits" });
  assert.deepEqual([live.ok && live.scope, live.ok && live.filename, page.clicked.length], ["full", null, 1]);
  const labelled = await exporter.exportRecords(list, { label: "hand-edits" });
  assert.match((labelled.ok && labelled.filename) || "", /^lahe-review-rev_export-hand-edits-\d{8}-\d{4}\.txt$/);
  assert.equal(exporter.last(), labelled);
});

test("a list export that fails says so with the given scope and no text", async () => {
  const { exporter, chips } = make();
  const got = await exporter.exportRecords(records(1), { scope: "full" });
  assert.deepEqual(
    [got.ok, got.scope, got.text, !got.ok && got.filename, !got.ok && got.code],
    [false, "full", null, null, "EXPORT_FAILED"]
  );
  assert.equal(chips.length, 1);
});

test("no action throws or rejects, a missing review id included", async () => {
  const { exporter, chips } = make({ review: "", records: null, store: { read: () => [] } });
  const results = await Promise.all([exporter.copyReview(), exporter.exportReview(), exporter.exportRecords(records(1))]);
  assert.deepEqual(results.map((one) => one.ok), [false, false, false]);
  assert.equal(chips.length, 3);
});

test("the module call reaches the configured exporter, and rejects when there is none", async () => {
  configure(null);
  const rejected = exportRecords([]);
  await assert.rejects(rejected, {
    message:
      "LAHE.exporter is not configured yet. The layer's boot configures it; a caller outside boot builds its own with createExport()."
  });
  const { exporter } = make();
  configure(exporter);
  const got = await exportRecords(records(1), { scope: "slice", download: false });
  assert.equal(got.ok, true);
  assert.equal(exporter.last(), got);
  configure(null);
});
