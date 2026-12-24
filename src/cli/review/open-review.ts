/*
 * read-when: Changing how lahe review and lahe write enroll a document in an agent session, or when a review opens on the wrong page.
 */

import fs from "node:fs";
import path from "node:path";
import { CLI_EXIT } from "../../contract/agent-commands.ts";
import { DEFAULT_PORT } from "../../contract/helper-address.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import type { SafeId } from "../../contract/safe-id.ts";
import { PAGES } from "../../contract/site-addresses.ts";
import { writeArtifact } from "../../server/rendering/artifact.ts";
import type { WrittenArtifact } from "../../server/rendering/artifact.ts";
import { artifactPath, isMarkdown } from "../../server/rendering/markdown-source.ts";
import { createStore, LEGACY_ID } from "../../server/sessions/agent-sessions.ts";
import type { SessionStore } from "../../server/sessions/agent-sessions.ts";
import { commandBlock } from "../../server/sessions/command-block.ts";
import { holderOfFile } from "../../server/sites/file-review.ts";
import type { Holder } from "../../server/sites/file-review.ts";
import { askStopWhenQuiet } from "../../server/system/stop-ask.ts";
import { REVIEW_OR_NEW } from "../add/add-options.ts";
import type { AddOptions } from "../add/add-options.ts";
import { addPage } from "../add/add-page.ts";
import { createReviewIndex } from "../reviews/review-index.ts";
import type { ReviewIndex } from "../reviews/review-index.ts";
import { LIMITS } from "../server/ask-server.ts";
import { stateDirFrom } from "../server/command.ts";
import type { Streams } from "../server/command.ts";
import { ourServerElsewhere } from "../server/ensure-server.ts";
import { findServer } from "../server/find-server.ts";
import { closeLastSession } from "../server/last-close.ts";
import { portTaken } from "../server/port-holder.ts";
import { bindSite } from "./bind-site.ts";
import { prepareNotes } from "./notes-path.ts";
import { openOthersReview, ownSessionHint } from "./others-review.ts";
import type { ReviewOptions } from "./review-options.ts";
import { openedText, sourceText } from "./review-text.ts";
import { planSite } from "./site-plan.ts";
import type { SiteAsked } from "./site-plan.ts";

const FAILED = 1;

export type Mode = { readonly kind: "document" } | { readonly kind: "notes"; readonly folder: string };

interface Opening {
  readonly dir: string;
  readonly options: ReviewOptions;
  readonly store: SessionStore;
  readonly index: ReviewIndex;
  readonly document: string;
}
interface InSession {
  readonly session: SafeId;
  readonly isNew: boolean;
}
interface Holding {
  readonly holder: Holder;
  readonly owner: string;
}
interface Planned {
  readonly rendered: WrittenArtifact | null;
  readonly site: SiteAsked | null;
  readonly add: AddOptions;
}
interface Opened {
  readonly code: number;
  readonly unanswered: boolean;
}

function whyOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function nameAction(asked: { readonly name: string | null; readonly mayName: boolean; readonly session: string }): {
  readonly apply: boolean;
  readonly note: string | null;
} {
  const { name, mayName, session } = asked;
  if (name === null) return { apply: false, note: null };
  if (mayName) return { apply: true, note: null };
  return {
    apply: false,
    note:
      "lahe review: --name was not applied, because this document already belongs to session " + session +
      "; to rename it, run: lahe session name " + session + " " + JSON.stringify(name)
  };
}

function whyNotOptions(options: ReviewOptions, isPlainMarkdown: boolean): string | null {
  if (isPlainMarkdown && (options.origins.length > 0 || options.remove || options.source)) {
    return "Markdown owns its generated page and local server; do not combine it with --origin, --remove, or --source.";
  }
  return options.newSession && options.session !== null ? "--new-session and --session are alternatives; pick one." : null;
}

function holding({ dir, index, document }: Opening): Holding | null {
  let holder: Holder | null;
  try {
    holder = holderOfFile(dir, document, index.all());
  } catch {
    return null;
  }
  return holder === null ? null : { holder, owner: index.ownerOf(holder.review) };
}

function isOwn({ options }: Opening, { holder, owner }: Holding): boolean {
  return owner === options.session || (owner === LEGACY_ID && options.adopt && options.review === holder.review);
}

function whyNoSecond(opening: Opening, held: Holding): string {
  const { options, store, document } = opening;
  const { holder, owner } = held;
  const next = isOwn(opening, held)
    ? "To start over, retire it first: lahe review retire " + holder.review + " --session " + String(options.session) + "\n"
    : "It belongs to another agent session. Ask your human before doing anything else with it.\n" +
      ownSessionHint(store, owner, options.session);
  return path.basename(document) + " already has a review (" + holder.review + "), and a file has one review. " + next;
}

function joinSession({ options, store, index }: Opening, streams: Streams): InSession {
  const named = options.session ?? (options.newSession ? null : index.sessionOf(options.target));
  const session = named === null ? store.create().id : store.requireOpen(named).id;
  if (!isSafeId(session)) throw new Error("invalid agent session id " + JSON.stringify(session));
  const isNew = named === null;
  const naming = nameAction({ name: options.name, mayName: isNew || options.session !== null, session });
  if (naming.apply) store.setName(session, options.name);
  else if (naming.note !== null) streams.err(naming.note + "\n");
  store.wake.ensure(session);
  return { session, isNew };
}

function isNotesPage({ dir, index, document }: Opening, session: string): boolean {
  const prior = index.newestTarget(session, artifactPath(dir, session, document));
  return prior !== null && index.get(prior)?.notes === true;
}

async function whyNoPages(dir: string, port: number): Promise<string | null> {
  const found = await findServer(dir, port, { totalMs: LIMITS.tryMs });
  if (found.state !== "none") return null;
  const elsewhere = await ourServerElsewhere(dir, port);
  if (elsewhere !== null) return elsewhere.why;
  const fromEnv = process.env[PAGES.PORT_ENV];
  const pages = fromEnv === undefined || fromEnv === "" ? PAGES.PORT : Number(fromEnv);
  if (!Number.isInteger(pages) || pages <= 0 || !(await portTaken(pages))) return null;
  return "port " + String(pages) + " is taken by another program, so the helper cannot serve pages. Free that port and run this again.";
}

function plan({ dir, options, index, document }: Opening, session: SafeId, isMarkdownPage: boolean, mode: Mode): Planned {
  const isNotes = mode.kind === "notes";
  if (isNotes && !isMarkdownPage) throw new Error("lahe write serves a Markdown file only");
  const rendered = isMarkdownPage ? writeArtifact(dir, session, document, { noFollow: isNotes }) : null;
  const prior = isNotes && rendered !== null ? index.newestTarget(session, rendered.target) : null;
  const isOrdinary = prior !== null && index.get(prior)?.notes !== true;
  const shown = rendered === null ? {} : { target: rendered.target, source: document };
  return {
    rendered,
    site: planSite(rendered?.target ?? document, document, rendered, options, isNotes),
    add: { ...options, ...shown, session, isNew: options.isNew || options.newSession || isOrdinary }
  };
}

async function open(opening: Opening, mode: Mode, planned: Planned, streams: Streams): Promise<Opened> {
  const { dir, options, index, document } = opening;
  const { rendered, site, add } = planned;
  if (add.isNew && add.review !== null) {
    streams.err(REVIEW_OR_NEW + "\n");
    return { code: CLI_EXIT.BAD_USAGE, unanswered: false };
  }
  const isNotes = mode.kind === "notes";
  const added = await addPage(add, site === null ? { by: "nobody" } : { by: "lahe", notes: isNotes }, streams, index);
  if (added.code !== CLI_EXIT.OK) return added;
  if (site !== null && added.review !== null) {
    const bound = await bindSite(dir, options.port ?? DEFAULT_PORT, added.review, site, add.session);
    if (bound.state === "failed") {
      streams.err("lahe review: " + bound.why + "\n");
      return { code: FAILED, unanswered: added.unanswered || bound.unanswered };
    }
    streams.out(openedText({ ...bound, site }, options.only, isNotes ? mode.folder : null));
  }
  if (rendered !== null) streams.out(sourceText(document, rendered, isNotes));
  return { code: CLI_EXIT.OK, unanswered: added.unanswered };
}

async function closeAgain({ dir, store }: Opening, session: string, unanswered: boolean): Promise<void> {
  store.close(session);
  if (store.openSessions().length > 0) return;
  if (unanswered) askStopWhenQuiet(dir, Date.now(), "a request to it was not answered");
  else await closeLastSession(dir, session, Date.now(), "the review failed and no agent session is open");
}

export async function openReview(asked: ReviewOptions, asMode: Mode, streams: Streams): Promise<number> {
  const stop = (why: string, code: number): number => {
    streams.err("lahe review: " + why + "\n");
    return code;
  };
  const document = path.resolve(asked.target);
  const isMarkdownPage = fs.existsSync(document) && isMarkdown(document);
  const wrong = whyNotOptions(asked, isMarkdownPage);
  if (wrong !== null) return stop(wrong, CLI_EXIT.BAD_USAGE);
  const found = stateDirFrom(asked.stateDir);
  if (!found.ok) return stop(found.why, FAILED);
  const { dir } = found;
  const store = createStore({ dir });
  const index = createReviewIndex(dir);
  let opening: Opening = { dir, options: asked, store, index, document };
  let mode = asMode;

  const held = mode.kind === "notes" ? null : holding(opening);
  if (held !== null) {
    if (asked.newSession || asked.isNew) return stop(whyNoSecond(opening, held).trimEnd(), CLI_EXIT.BAD_USAGE);
    const { holder } = held;
    if (!isOwn(opening, held)) return openOthersReview({ ...opening, ...held, target: document }, streams);
    const byName = holder.tier > 1 || holder.moved === true || holder.ruled === true;
    if (byName && asked.review === null && isSafeId(holder.review)) {
      opening = { ...opening, options: { ...asked, review: holder.review } };
    }
  }

  let joined: InSession;
  try {
    joined = joinSession(opening, streams);
  } catch (error) {
    return stop(whyOf(error), FAILED);
  }
  const { session, isNew } = joined;
  const leave = (why: string, code: number): number => {
    if (isNew) store.close(session);
    return stop(why, code);
  };
  if (mode.kind === "document" && isMarkdownPage && isNotesPage(opening, session)) {
    const notes = prepareNotes(document);
    if (notes.state === "refused") return leave("this file is a notes page, and " + notes.why, CLI_EXIT.BAD_USAGE);
    mode = { kind: "notes", folder: notes.folder };
  }
  const noPages = await whyNoPages(dir, asked.port ?? DEFAULT_PORT);
  if (noPages !== null) return leave(noPages, FAILED);
  let planned: Planned;
  try {
    planned = plan(opening, session, isMarkdownPage, mode);
  } catch (error) {
    return leave(whyOf(error), FAILED);
  }
  if (held === null && mode.kind === "document") {
    index.again();
    const since = holding(opening);
    if (since !== null && since.owner !== session) {
      if (isNew) store.close(session);
      return openOthersReview({ ...opening, ...since, target: document }, streams);
    }
  }
  const opened = await open(opening, mode, planned, streams);
  if (opened.code !== CLI_EXIT.OK) {
    if (isNew) await closeAgain(opening, session, opened.unanswered);
    return opened.code;
  }
  streams.out((planned.site === null ? "\n" : "") + commandBlock({ dir, session }));
  return opened.code;
}
