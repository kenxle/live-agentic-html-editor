/*
 * read-when: Changing the rail's Copy and Export, the export filename or scope label, or when exported text is wrong or a copy fails.
 */

import type { FailureCode } from "../../../contract/failure-codes.ts";
import { failure } from "../../../contract/failures.ts";
import type { Failure } from "../../../contract/failures.ts";
import { DEFAULT_SERVER_ORIGIN } from "../../../contract/server-address.ts";
import type { Item } from "../../../contract/record.ts";
import { renderText } from "../../../domain/review-text.ts";
import { ambientFetch, askForReview, messageOf, recordsFromBody, unionById } from "./export-source.ts";
import type { ProbeAnswer, ProbeFetch } from "./export-source.ts";

export const SCOPE = { FULL: "full", SLICE: "slice" } as const;
export type ExportScope = (typeof SCOPE)[keyof typeof SCOPE];

export const SLICE_LABEL: string =
  "This is this page's slice of the review: the items this browser is holding. " +
  "The local helper was not reachable, so anything recorded on another origin, in another browser, " +
  "or in another profile is not in this file.";

export interface RenderInput {
  readonly records: readonly Item[];
  readonly scope: ExportScope;
  readonly review: string;
  readonly title?: string | null;
}
export interface FilenameInput {
  readonly review?: string | null;
  readonly scope?: ExportScope | null;
  readonly label?: string | null;
  readonly title?: string | null;
  readonly at?: Date;
}

export interface ExportClipboard {
  writeText(text: string): Promise<void>;
}
export interface ExportWindow {
  setTimeout(handler: () => void, ms: number): number;
  clearTimeout(id: number): void;
  readonly URL?: { createObjectURL(file: Blob): string; revokeObjectURL(url: string): void };
  readonly Blob?: new (parts: string[], options: { type: string }) => Blob;
  readonly navigator?: { readonly clipboard?: ExportClipboard };
}
export interface DownloadAnchor<A extends DownloadAnchor<A>> {
  href: string;
  download: string;
  rel: string;
  readonly style: { display: string };
  readonly parentNode: { removeChild(child: A): unknown } | null;
  click(): void;
}
export interface ExportDocument<A extends DownloadAnchor<A>> {
  readonly title: string;
  readonly body: { appendChild(child: A): unknown } | null;
  readonly documentElement: { appendChild(child: A): unknown };
  createElement(tagName: "a"): A;
}
export interface ExportOptions<A extends DownloadAnchor<A>> {
  readonly review: string;
  readonly token?: string;
  readonly serverOrigin?: string;
  readonly store?: { read(reviewId: string): readonly Item[] } | null;
  readonly sync?: { status(): { readonly cspRefused?: boolean } | null } | null;
  readonly rail?: { readonly failures: { add(failure: Failure): unknown } } | null;
  readonly document?: ExportDocument<A> | null;
  readonly window?: ExportWindow | null;
  readonly fetch?: ProbeFetch | null;
  readonly clipboard?: ExportClipboard | null;
  readonly records?: (() => readonly Item[]) | null;
}

export type CopyResult =
  | { readonly ok: true; readonly action: "copy"; readonly scope: ExportScope; readonly text: string; readonly characters: number }
  | {
      readonly ok: false;
      readonly action: "copy";
      readonly scope: ExportScope | null;
      readonly text: string | null;
      readonly code: "COPY_FAILED";
      readonly error: string;
    };
export type ReviewFileResult =
  | { readonly ok: true; readonly action: "export"; readonly scope: ExportScope; readonly text: string; readonly filename: string }
  | {
      readonly ok: false;
      readonly action: "export";
      readonly scope: ExportScope | null;
      readonly text: string | null;
      readonly filename: string | null;
      readonly code: "EXPORT_FAILED";
      readonly error: string;
    };
export type RecordsResult =
  | {
      readonly ok: true;
      readonly action: "export_records";
      readonly scope: ExportScope;
      readonly text: string;
      readonly filename: string | null;
    }
  | {
      readonly ok: false;
      readonly action: "export_records";
      readonly scope: ExportScope | null;
      readonly text: null;
      readonly filename: null;
      readonly code: "EXPORT_FAILED";
      readonly error: string;
    };
export type ExportResult = CopyResult | ReviewFileResult | RecordsResult;
export interface RecordsOptions {
  readonly scope?: ExportScope;
  readonly download?: boolean;
  readonly filename?: string;
  readonly label?: string;
}

export interface Exporter {
  readonly copyReview: () => Promise<CopyResult>;
  readonly exportReview: () => Promise<ReviewFileResult>;
  exportRecords(records: readonly Item[], options?: RecordsOptions): Promise<RecordsResult>;
  scopeNow(): Promise<{ readonly scope: ExportScope; readonly records: number; readonly probe: ProbeAnswer }>;
  last(): ExportResult | null;
}

interface Gathered {
  readonly scope: ExportScope;
  readonly records: readonly Item[];
  readonly probe: ProbeAnswer;
}

const FILE_PREFIX = "lahe-review-";
const FILE_SUFFIX = ".txt";
const SLICE_FILE_MARK = "-this-page-slice";
const TITLE_MAX = 40;
const FILE_TYPE = "text/plain;charset=utf-8";
const NOT_CONFIGURED =
  "LAHE.exporter is not configured yet. The layer's boot configures it; a caller outside boot builds its own with createExport().";

function isExportScope(value: unknown): value is ExportScope {
  return value === SCOPE.FULL || value === SCOPE.SLICE;
}

function isList(value: unknown): boolean {
  return Array.isArray(value);
}

function isReviewId(value: unknown): boolean {
  return typeof value === "string" && value !== "";
}

function canMakeUrls(urls: unknown): boolean {
  return (
    (typeof urls === "object" || typeof urls === "function") &&
    urls !== null &&
    "createObjectURL" in urls &&
    typeof urls.createObjectURL === "function"
  );
}

export function renderReviewText(input: RenderInput): string {
  const { records, scope, review } = input;
  if (!isList(records)) throw new TypeError("renderReviewText: records must be an array");
  if (!isExportScope(scope)) {
    throw new Error("renderReviewText: scope must be " + SCOPE.FULL + " or " + SCOPE.SLICE + ", got " + String(scope));
  }
  if (!isReviewId(review)) {
    throw new TypeError("renderReviewText: a review id is required; the text names the review it came from");
  }
  const body = renderText({ id: review, items: records, title: input.title ?? null });
  return scope === SCOPE.FULL ? body : SLICE_LABEL + "\n\n" + body;
}

function safeName(text: string): string {
  return text.replace(/[^A-Za-z0-9._-]+/g, "-");
}

function stamp(at: Date): string {
  const two = (n: number): string => String(n).padStart(2, "0");
  return (
    String(at.getFullYear()) + two(at.getMonth() + 1) + two(at.getDate()) + "-" + two(at.getHours()) + two(at.getMinutes())
  );
}

function titlePart(title: string): string {
  const slug = safeName(title.trim()).replace(/^-+|-+$/g, "").slice(0, TITLE_MAX).replace(/-+$/, "");
  return slug === "" ? "" : slug + "-";
}

export function filenameFor(input: FilenameInput): string {
  const id = safeName(input.review || "review");
  const label = input.label ? "-" + safeName(input.label) : "";
  const mark = input.scope === SCOPE.SLICE ? SLICE_FILE_MARK : "";
  return FILE_PREFIX + titlePart(input.title ?? "") + id + label + "-" + stamp(input.at ?? new Date()) + mark + FILE_SUFFIX;
}

function ambientWindow(): ExportWindow | null {
  return "window" in globalThis ? window : null;
}

function ambientClipboard(): ExportClipboard | null {
  if (!("navigator" in globalThis) || !("clipboard" in navigator)) return null;
  return navigator.clipboard;
}

function saveFile<A extends DownloadAnchor<A>>(
  doc: ExportDocument<A>,
  win: ExportWindow,
  text: string,
  filename: string
): void {
  const urls = win.URL ?? ("URL" in globalThis ? URL : null);
  const blobClass = win.Blob ?? ("Blob" in globalThis ? Blob : null);
  if (urls === null || !canMakeUrls(urls) || blobClass === null) {
    throw new Error("this browser gave the page no way to save a file");
  }
  const href = urls.createObjectURL(new blobClass([text], { type: FILE_TYPE }));
  const anchor = doc.createElement("a");
  anchor.href = href;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  (doc.body ?? doc.documentElement).appendChild(anchor);
  anchor.click();
  anchor.parentNode?.removeChild(anchor);
  win.setTimeout(() => {
    urls.revokeObjectURL(href);
  }, 0);
}

export function createExport<A extends DownloadAnchor<A>>(options: ExportOptions<A>): Exporter {
  const win = options.window ?? ambientWindow();
  const fetching = options.fetch ?? ambientFetch();
  const given = options.document ?? null;
  const ambient = given === null && "document" in globalThis ? document : null;
  let latest: ExportResult | null = null;

  function requireReview(): string {
    if (!isReviewId(options.review)) {
      throw new Error("export: a review id is required; the text names the review it came from");
    }
    return options.review;
  }

  function pageTitle(): string | null {
    const title: unknown = (given ?? ambient)?.title;
    return typeof title === "string" ? title.trim() || null : null;
  }

  function localRecords(): readonly Item[] {
    if (options.records) return options.records();
    return options.store ? options.store.read(requireReview()) : [];
  }

  function isRefusedByPolicy(): boolean {
    try {
      return options.sync?.status()?.cspRefused === true;
    } catch {
      return false;
    }
  }

  async function gather(): Promise<Gathered> {
    const mine = localRecords();
    const answer = await askForReview({
      serverOrigin: options.serverOrigin || DEFAULT_SERVER_ORIGIN,
      review: requireReview,
      token: options.token ?? "",
      isRefusedByPolicy,
      fetching,
      timers: win
    });
    if (!answer.reachable) return { scope: SCOPE.SLICE, records: mine, probe: answer };
    const theirs = recordsFromBody(answer.body);
    return { scope: SCOPE.FULL, records: theirs === null ? mine : unionById(mine, theirs), probe: answer };
  }

  function render(records: readonly Item[], scope: ExportScope): string {
    return renderReviewText({ records, scope, review: requireReview(), title: pageTitle() });
  }

  async function writeClipboard(text: string): Promise<void> {
    const clipboard = options.clipboard ?? win?.navigator?.clipboard ?? ambientClipboard();
    if (clipboard === null) throw new Error("this browser gave the page no clipboard to write to");
    await clipboard.writeText(text);
  }

  function download(text: string, filename: string): void {
    if (win !== null && given !== null) saveFile(given, win, text, filename);
    else if (win !== null && ambient !== null) saveFile<HTMLAnchorElement>(ambient, win, text, filename);
    else throw new Error("export: there is no page here to download from");
  }

  function raise(code: FailureCode, error: unknown): string {
    const message = messageOf(error);
    options.rail?.failures.add(failure(code, message));
    return message;
  }

  function remember<R extends ExportResult>(result: R): R {
    latest = result;
    return result;
  }

  return {
    async copyReview() {
      let scope: ExportScope | null = null;
      let text: string | null = null;
      try {
        const got = await gather();
        scope = got.scope;
        text = render(got.records, scope);
        await writeClipboard(text);
        return remember({ ok: true, action: "copy", scope, text, characters: text.length });
      } catch (error) {
        const message = raise("COPY_FAILED", error);
        return remember({ ok: false, action: "copy", scope, text, code: "COPY_FAILED", error: message });
      }
    },
    async exportReview() {
      let scope: ExportScope | null = null;
      let text: string | null = null;
      let filename: string | null = null;
      try {
        const got = await gather();
        scope = got.scope;
        text = render(got.records, scope);
        filename = filenameFor({ review: requireReview(), scope, title: pageTitle() });
        download(text, filename);
        return remember({ ok: true, action: "export", scope, text, filename });
      } catch (error) {
        const message = raise("EXPORT_FAILED", error);
        return remember({ ok: false, action: "export", scope, text, filename, code: "EXPORT_FAILED", error: message });
      }
    },
    async exportRecords(records, how = {}) {
      try {
        const scope = how.scope ?? (await gather()).scope;
        const text = render(records, scope);
        const filename =
          how.filename || filenameFor({ review: requireReview(), scope, label: how.label ?? null, title: pageTitle() });
        const wantsFile = how.download !== false;
        if (wantsFile) download(text, filename);
        return remember({ ok: true, action: "export_records", scope, text, filename: wantsFile ? filename : null });
      } catch (error) {
        const message = raise("EXPORT_FAILED", error);
        return remember({
          ok: false,
          action: "export_records",
          scope: how.scope ?? null,
          text: null,
          filename: null,
          code: "EXPORT_FAILED",
          error: message
        });
      }
    },
    async scopeNow() {
      const got = await gather();
      return { scope: got.scope, records: got.records.length, probe: got.probe };
    },
    last: () => latest
  };
}

const configured: { exporter: Pick<Exporter, "exportRecords"> | null } = { exporter: null };

export function configure(instance: Pick<Exporter, "exportRecords"> | null): void {
  configured.exporter = instance;
}

export function exportRecords(records: readonly Item[], options?: RecordsOptions): Promise<RecordsResult> {
  if (configured.exporter === null) return Promise.reject(new Error(NOT_CONFIGURED));
  return configured.exporter.exportRecords(records, options);
}
