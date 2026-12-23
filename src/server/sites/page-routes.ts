/*
 * read-when: A page, image or link does not load on a site, or changing the order of the checks a request goes through.
 */

import fs from "node:fs";
import type http from "node:http";
import path from "node:path";
import { route } from "../../contract/routes.ts";
import { FILE_LIMIT } from "../rendering/markdown-links.ts";
import { isMarkdown } from "../rendering/markdown-source.ts";
import { within } from "../rendering/pandoc.ts";
import { withTabIcon } from "../rendering/tab-icon.ts";
import { createNoteOnce } from "../store/helper-log.ts";
import type { HelperLog } from "../store/helper-log.ts";
import { realOrNull } from "../store/real-paths.ts";
import { pickReview } from "./file-review.ts";
import type { PageReview } from "./file-review.ts";
import { movedCopyOnSite } from "./gone-worktree.ts";
import { isStaticPage } from "./heal.ts";
import { isPage, isSecretPath, isWithin } from "./home-boundary.ts";
import { gonePage, libraryAddress, movedNote, ownReviewNote, unknownNamePage } from "./lahe-pages.ts";
import { createOwnAddresses } from "./own-address.ts";
import { filesUnderMounts } from "./named-files.ts";
import { oldSpellings } from "./old-origins.ts";
import { answersFor, codeOf, couldNotRead, createPackagedFiles, isNotThere, isPageLoad } from "./page-answers.ts";
import type { PageAnswers } from "./page-answers.ts";
import { candidateOf, decodePath, locate, mountPrefixOf, urlDirOf } from "./page-paths.ts";
import { spellingsFor } from "./page-records.ts";
import { datedPage } from "./page-render.ts";
import type { PageRender } from "./page-render.ts";
import { currentHelperOrigin, placeNote, withoutReviewTag, withReviewTag } from "./served-tag.ts";
import type { SiteEntry } from "./site-entry.ts";
import { registryFor } from "./site-registry.ts";
import { drawSitePage } from "./site-render.ts";
import type { Sites } from "./sites.ts";

export interface PageRoutesOptions {
  readonly dir: string;
  readonly sites: Sites;
  readonly log?: HelperLog | null | undefined;
  readonly printedPort?: (() => number | null) | undefined;
}

export interface PageRoutes {
  handle(req: http.IncomingMessage, res: http.ServerResponse, name: string): void;
}

interface Ctx {
  readonly req: http.IncomingMessage;
  readonly res: http.ServerResponse;
  readonly answers: PageAnswers;
  readonly name: string;
  readonly site: SiteEntry;
  readonly pagePath: string;
  readonly waited: boolean;
}

interface Target {
  readonly file: string;
  readonly real: string;
  readonly base: string;
  readonly prefix: string;
  readonly mounted: boolean;
}

interface Extra {
  readonly readOnly?: boolean;
  readonly note?: string;
}

const RETRY_SECONDS = { refresh: "15" } as const;
const KEPT_AFTER_MS = 1000;

export function createPageRoutes(options: PageRoutesOptions): PageRoutes {
  const { dir, sites } = options;
  const log = options.log ?? null;
  const printedPort = options.printedPort ?? ((): null => null);
  const stateDirs = [path.resolve(dir)];
  const realState = realOrNull(dir);
  if (realState !== null && !stateDirs.includes(realState)) stateDirs.push(realState);
  const packaged = createPackagedFiles({ dir, log });
  const notes = createNoteOnce(log, "pages: further notes of this kind are not logged until the helper restarts");
  const refusals = createNoteOnce(log, "pages: further refused files are not logged until the helper restarts");
  const addresses = createOwnAddresses({ dir, sites, printedPort, inStateDir });

  function inStateDir(file: string): boolean {
    return stateDirs.some((state) => isWithin(file, state));
  }

  function libraryHref(): string {
    const port = printedPort();
    return port === null ? currentHelperOrigin(dir) + route("catalog.page").path : libraryAddress(port);
  }

  function sayOnce(key: string, line: string): void {
    notes.say(key, line);
  }

  function unreadable(ctx: Ctx, file: string, error: unknown): void {
    const why = error instanceof Error ? error.message : String(error);
    sayOnce("read\u0000" + file + "\u0000" + (codeOf(error) ?? why), "pages: could not read " + file + ": " + why);
    ctx.answers.text(500, "could not read " + path.basename(file) + "\n");
  }

  function sayOverLimit(file: string, over: number): void {
    if (over <= 0) return;
    sayOnce(
      "limit\u0000" + file,
      "pages: " + file + " names more than " + String(FILE_LIMIT) + " files under mounts; the " + String(over) +
        " past the limit are not listed and show broken"
    );
  }

  function readPage(ctx: Ctx, file: string, gone: () => void): string | null {
    try {
      return fs.readFileSync(file, "utf8");
    } catch (error) {
      if (isNotThere(error)) gone();
      else unreadable(ctx, file, error);
      return null;
    }
  }

  function sendWholeFile(ctx: Ctx, file: string, size: number, gone: () => void): void {
    try {
      ctx.answers.file(file, size);
    } catch (error) {
      if (isNotThere(error)) gone();
      else unreadable(ctx, file, error);
    }
  }

  function listNamedBy(ctx: Ctx, file: string, html: string, urlDir: string): void {
    const prefix = mountPrefixOf(urlDir);
    const folder = realOrNull(path.dirname(file));
    if (prefix === null || folder === null) return;
    const named = filesUnderMounts(html, urlDir, ctx.site.mounts, { within: { prefix, dir: folder }, css: true });
    if (named.files.length > 0) sites.addMountFiles(ctx.name, named.files);
    sayOverLimit(file, named.over);
  }

  function reviewFor(ctx: Ctx, target: Target): PageReview | null {
    const paths = target.real === target.file ? [target.file] : [target.file, target.real];
    return pickReview(dir, ctx.site, { paths, real: target.real, mounted: target.mounted });
  }

  function tagged(ctx: Ctx, target: Target, match: PageReview, html: string): string {
    const old = oldSpellings(registryFor(dir), ctx.site, target.real, match.meta);
    const spellings = spellingsFor(dir, ctx.name, ctx.pagePath, target.real, match);
    return withReviewTag(dir, match, target.file, html, old, spellings);
  }

  function serveHtmlPage(ctx: Ctx, target: Target, gone: () => void): void {
    let html = readPage(ctx, target.file, gone);
    if (html === null) return;
    if (target.mounted) listNamedBy(ctx, target.file, html, urlDirOf(target.prefix, target.base, target.file));
    const match = reviewFor(ctx, target);
    if (match !== null) html = tagged(ctx, target, match, html);
    ctx.answers.html(200, withTabIcon(html));
  }

  function serveNotDrawn(ctx: Ctx, file: string): void {
    sayOnce("slow\u0000" + file, "pages: pandoc did not finish " + file + " in time; the page asks again by itself");
    ctx.answers.text(503, "Lahe is still drawing " + path.basename(file) + ". This page tries again by itself.\n", RETRY_SECONDS);
  }

  function serveLater(ctx: Ctx, shown: PageRender | null, ready: Promise<void>): void {
    const { req, res, name } = ctx;
    (shown === null ? ready : within(ready, KEPT_AFTER_MS))
      .then(() => {
        if (!res.destroyed) answer(req, res, name, shown !== null);
      })
      .catch((error: unknown) => {
        log?.helperLog("unhandled error serving a page of " + name + ": " + (error instanceof Error ? error.message : String(error)));
        if (res.headersSent) res.end();
        else ctx.answers.text(500, "could not serve this page\n");
      });
  }

  function serveMarkdown(ctx: Ctx, target: Target, extra: Extra, gone: () => void): void {
    const match = extra.readOnly === true ? null : reviewFor(ctx, target);
    const note = extra.note ?? (match === null ? null : "");
    let over = 0;
    let render: PageRender;
    try {
      const drawing = drawSitePage(
        sites,
        { name: ctx.name, site: ctx.site },
        target.file,
        target.base,
        target.prefix,
        note,
        (past) => {
          over = past;
        }
      );
      if (drawing.state === "drawn") {
        render = drawing.render;
      } else {
        const { shown, ready, stalled } = drawing;
        if (shown === null && stalled) {
          serveNotDrawn(ctx, target.file);
          return;
        }
        if (shown === null || !(ctx.waited || stalled)) {
          serveLater(ctx, shown, ready);
          return;
        }
        render = shown;
      }
    } catch (error) {
      if (isNotThere(error) && couldNotRead(error, target.file)) gone();
      else if (couldNotRead(error, target.file)) unreadable(ctx, target.file, error);
      else ctx.answers.text(500, "could not render " + path.basename(target.file) + "\n");
      return;
    }
    if (render.note !== null) sayOnce("render-note\u0000" + render.note, "pages: " + render.note);
    sayOverLimit(target.file, over);
    let html = datedPage(render);
    if (match !== null) {
      if (render.linked.length > 0) sites.addLinked(ctx.name, match.review, render.linked);
      html = tagged(ctx, target, match, html);
    }
    ctx.answers.html(200, html);
  }

  function copyBaseOf(site: SiteEntry): string | null {
    const { main_checkout: main, worktree_root: worktree } = site;
    if (main === undefined || main === null || worktree === undefined || worktree === null) return null;
    const base = path.join(main, path.relative(worktree, site.root));
    return site.mode === "page-only" ? path.dirname(base) : base;
  }

  function serveCopy(ctx: Ctx, missing: string, copy: string): void {
    const gone = (): void => {
      serveNoCopy(ctx, missing);
    };
    let heldBy: string | null = null;
    if (isPage(copy)) {
      const own = addresses.siteOf(copy);
      const match = own === null ? null : addresses.reviewOn(own.site, copy);
      if (own !== null && match !== null && addresses.holdsGoneFile(match, missing, ctx)) {
        if (isPageLoad(ctx.req)) {
          ctx.answers.redirect(own.url);
          return;
        }
      } else if (match !== null) {
        heldBy = addresses.titleOf(match.review, copy);
      }
    }
    sayOnce("moved\u0000" + missing, "pages: " + missing + " is gone with its worktree; showing " + copy + " read-only");
    const note = movedNote(missing, copy, libraryHref(), heldBy);
    if (isMarkdown(copy)) {
      const base = copyBaseOf(ctx.site);
      if (base === null) {
        ctx.answers.notFound();
        return;
      }
      serveMarkdown(ctx, { file: copy, real: copy, base, prefix: "/", mounted: false }, { readOnly: true, note }, gone);
      return;
    }
    if (isStaticPage(copy)) {
      const html = readPage(ctx, copy, gone);
      if (html !== null) ctx.answers.html(200, withTabIcon(placeNote(withoutReviewTag(html), note)));
      return;
    }
    let size: number;
    try {
      size = fs.statSync(copy).size;
    } catch (error) {
      if (isNotThere(error)) gone();
      else unreadable(ctx, copy, error);
      return;
    }
    sendWholeFile(ctx, copy, size, gone);
  }

  function serveNoCopy(ctx: Ctx, missing: string): void {
    if (!isPage(missing)) {
      ctx.answers.notFound();
      return;
    }
    const moved = isPageLoad(ctx.req) ? addresses.paired(missing) : null;
    if (moved !== null) {
      ctx.answers.redirect(moved);
      return;
    }
    sayOnce("gone\u0000" + missing, "pages: " + missing + " is gone; served the file-is-gone page");
    ctx.answers.html(410, gonePage(missing, libraryHref()), RETRY_SECONDS);
  }

  function serveGone(ctx: Ctx, missing: string): void {
    const copy = movedCopyOnSite(registryFor(dir), ctx.site, missing);
    if (copy === null) serveNoCopy(ctx, missing);
    else if (inStateDir(copy)) ctx.answers.notFound();
    else serveCopy(ctx, missing, copy);
  }

  function serveElsewhere(ctx: Ctx, target: Target, gone: () => void): void {
    const note = ownReviewNote(target.real);
    if (isMarkdown(target.file)) {
      serveMarkdown(ctx, target, { readOnly: true, note }, gone);
      return;
    }
    const html = readPage(ctx, target.file, gone);
    if (html === null) return;
    listNamedBy(ctx, target.file, html, urlDirOf(target.prefix, target.base, target.file));
    ctx.answers.html(200, withTabIcon(placeNote(withoutReviewTag(html), note)));
  }

  function refuse(ctx: Ctx, kind: string, real: string, why: string): void {
    refusals.say(kind + "\u0000" + ctx.name + "\u0000" + real, "pages: refused " + real + " on " + ctx.name + ": " + why);
    ctx.answers.notFound();
  }

  function answer(req: http.IncomingMessage, res: http.ServerResponse, name: string, waited: boolean): void {
    const answers = answersFor(req, res);
    const site = sites.get(name);
    const rawPath = (req.url ?? "").split("?")[0]?.split("#")[0] ?? "";
    const decoded = decodePath(rawPath);
    if (site === null) {
      if (decoded !== null && packaged(answers, decoded)) return;
      sayOnce("unknown\u0000" + name, "pages: no document by the name " + name);
      answers.html(404, unknownNamePage(name, libraryHref()));
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      answers.text(405, "method not allowed\n");
      return;
    }
    if (!rawPath.startsWith("/")) {
      answers.text(400, "bad request\n");
      return;
    }
    if (decoded === null) {
      answers.notFound();
      return;
    }
    if (packaged(answers, decoded)) return;
    const where = locate(site, decoded, rawPath);
    if (where === null) {
      answers.notFound();
      return;
    }
    const ctx: Ctx = { req, res, answers, name, site, pagePath: rawPath, waited };
    const candidate = where.page ? site.root : candidateOf(where, decoded);
    if (candidate === null || inStateDir(candidate)) {
      answers.notFound();
      return;
    }
    const gone = (): void => {
      if (where.mounted) answers.notFound();
      else serveGone(ctx, candidate);
    };
    let stat: fs.Stats;
    let real: string;
    let realBase: string;
    try {
      stat = fs.statSync(candidate);
      real = fs.realpathSync.native(candidate);
      realBase = fs.realpathSync.native(where.base);
    } catch (error) {
      if (isNotThere(error)) gone();
      else unreadable(ctx, candidate, error);
      return;
    }
    if (!isWithin(real, realBase) || !stat.isFile() || inStateDir(real)) {
      const leftAt =
        !isWithin(real, realBase) && !where.mounted && isPageLoad(req) && isPage(candidate) ? addresses.paired(candidate) : null;
      if (leftAt !== null) answers.redirect(leftAt);
      else answers.notFound();
      return;
    }
    if (isSecretPath(real)) {
      refuse(ctx, "secret", real, "it is a secret path");
      return;
    }
    if (where.mounted && !sites.listed(name, real)) {
      refuse(ctx, "unlisted", real, "no page on the site links to it");
      return;
    }
    const target: Target = { file: candidate, real, base: where.base, prefix: where.prefix, mounted: where.mounted };
    if (where.mounted && isPage(candidate) && addresses.hasOwnReview(real)) {
      const own = isPageLoad(req) ? addresses.siteOf(real) : null;
      if (own !== null) answers.redirect(own.url);
      else serveElsewhere(ctx, target, gone);
      return;
    }
    if (isMarkdown(candidate)) serveMarkdown(ctx, target, {}, gone);
    else if (isStaticPage(candidate)) serveHtmlPage(ctx, target, gone);
    else sendWholeFile(ctx, candidate, stat.size, gone);
  }

  return {
    handle(req, res, name) {
      answer(req, res, name, false);
    }
  };
}
