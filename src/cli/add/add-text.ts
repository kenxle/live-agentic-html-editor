/*
 * read-when: Changing what lahe add prints.
 */

import path from "node:path";
import { SCRIPT_ATTR, scriptTag } from "../../contract/script-tag.ts";
import type { ScriptTagOptions } from "../../contract/script-tag.ts";
import { LIBRARY_PATH } from "../../server/sites/served-tag.ts";
import { REASON as OLDER_THAN_CODE, reasonSentence } from "../../server/system/source-stamp.ts";
import type { AddOptions } from "./add-options.ts";
import { LAYER, LAYER_NAME } from "./layer-copy.ts";
import type { Recorded } from "./record-review.ts";
import { FILE_ORIGIN } from "./target.ts";
import type { TargetKind } from "./target.ts";

export interface AddReport {
  readonly options: Pick<AddOptions, "target" | "source">;
  readonly target: string;
  readonly kind: TargetKind;
  readonly session: string;
  readonly reviewDir: string;
  readonly recorded: Recorded;
  readonly reuseWhy: string | null;
  readonly tag: ScriptTagOptions & { readonly helper: string; readonly fallback: string };
  readonly origins: readonly string[];
  readonly originNote: string;
  readonly placed: string | null;
  readonly served: boolean;
  readonly carriesLine: boolean;
  readonly onlyThisPage: boolean;
}

function tokenWarning(where: string): readonly string[] {
  return [
    "  A per-review token is in " + where + ".",
    "  A token inside a repository can be committed and shared with everyone who reads the file.",
    "  It opens this one review's feedback and nothing else: not your machine, not another review."
  ];
}

function serverNote({ server, did, unconfirmed }: Recorded): string {
  if (server.change === "started") return "  (started just now)";
  if (unconfirmed !== null) {
    return "  (already running, and left alone: it did not confirm this review (" + unconfirmed + "), and finds it on disk when next asked)";
  }
  if (server.change === "kept") return "  (already running, and left alone: a reviewer has a page open on it)";
  if (server.change === "replaced") {
    return server.why === "older-code" ? "  (restarted: " + OLDER_THAN_CODE + ")" : "  (restarted: it used an older service contract)";
  }
  if (did === "learned") return "  (already running, and it picked this review up without a restart)";
  if (did === "wrote") return "  (already running and holding this review, so it did the writing itself: no bounce)";
  return "  (already running)";
}

function restartLines({ server }: Recorded): readonly string[] {
  if (server.change === "kept") return ["", "  " + server.sentence];
  if (server.change !== "replaced") return [];
  const why =
    server.why === "older-code"
      ? [
          "  " + reasonSentence(", so it was stopped and started again."),
          "  Any review page open right now goes unreachable for a moment and reconnects on its own."
        ]
      : ["  " + server.sentence.charAt(0).toUpperCase() + server.sentence.slice(1) + ", so it was started again."];
  return [
    "",
    ...why,
    "  Nothing was lost: the log is append-only, tokens survive a restart, and any page still",
    "  open re-posts what it was holding as soon as it reconnects."
  ];
}

function servedLines({ options, target, kind, carriesLine }: AddReport): readonly string[] {
  const name = path.basename(target);
  const where =
    kind === "static-folder"
      ? [
          "  Nothing was written into " + name + "/. Every page this folder's server hands out",
          "  carries the script line in the response, including pages written after this review was opened,",
          "  so no review id and no token land in your folder and no page has to be enrolled by hand."
        ]
      : [
          "  Nothing was written into " + name + ". The script line goes into the response,",
          "  put there by the helper, which serves this page itself, so no review id and no token land in your folder."
        ];
  const old = [
    "",
    "  This page still carries a script line on disk from an earlier run. It was left exactly as it is.",
    "  Take it out with: lahe add " + options.target + " --remove"
  ];
  return [
    ...where,
    "  The helper publishes the library at " + LIBRARY_PATH + " on the page's own address,",
    "  so no copy of it sits beside the page either.",
    ...(carriesLine ? old : []),
    ""
  ];
}

function openLines({ options, target, origins }: AddReport): readonly string[] {
  const served = origins.find((origin) => origin !== FILE_ORIGIN);
  if (served !== undefined) {
    return [
      "  Open it:  likely " + served + "/" + path.basename(target),
      "            (whatever your local server publishes this file at)",
      "  Fallback: file://" + target + ", which works because " + FILE_ORIGIN + " is registered too."
    ];
  }
  return [
    "  Fallback: file://" + target + "  (works with no server at all; the ordinary path is below)",
    "",
    "  This review is registered for " + FILE_ORIGIN + " only, which is what a page opened from disk sends.",
    "  For the ordinary path, let this tool serve the page and print one URL to open:",
    "    lahe review " + options.target,
    "  Or register your own server's origin here:",
    "    lahe add " + options.target + " --origin <origin>   (for example http://127.0.0.1:8000)"
  ];
}

function pageLines(report: AddReport, placed: string): readonly string[] {
  const name = path.basename(report.target);
  return [
    "  The script line is in " + name + ", " + placed + ".",
    "  The helper serves the library at that URL, so the line works from any folder this page is served out of.",
    "  " + LAYER_NAME + " sits beside the page as the fallback, so the page still opens with the helper down:",
    "  you get the rail, an honest unreachable status, and your work kept in this browser until it is back.",
    "",
    ...tokenWarning(name),
    "",
    ...openLines(report)
  ];
}

function appLines({ options, tag, origins }: AddReport): readonly string[] {
  const snippet = [
    "<!-- lahe setup note: this comment is not a development guard.",
    "     Wrap the script in your framework's actual development-only conditional before pasting it.",
    "     It carries a per-review token. -->",
    scriptTag(tag)
  ].join("\n");
  const [first = ""] = origins;
  return [
    "  Nothing was edited. This is a commented snippet, not a development guard.",
    "  Wrap the script in your framework's actual development-only conditional before pasting it:",
    "",
    ...snippet.split("\n").map((line) => "    " + line),
    "",
    "  The helper serves the library at that src, so your app serves nothing extra to review with it running.",
    "",
    "  The onerror line is the fallback, and it only runs when the helper is down. For it to load,",
    "  copy the built library to whatever your server publishes at " + tag.fallback + ":",
    "    cp " + LAYER + " <your public directory>/" + LAYER_NAME,
    "  Point it somewhere else by editing " + SCRIPT_ATTR.FALLBACK + " on the line. Skip it and you",
    "  lose only the helper-is-down case: the page then loads nothing at all while the helper is off.",
    "  A strict development CSP can refuse an inline onerror (script-src without 'unsafe-inline').",
    "  The primary src still loads there, so the fallback is what you lose, not the review.",
    "",
    ...tokenWarning("the line above, and it goes into a file in your repository"),
    "",
    origins.length === 1 ? "  Then open your dev server on " + first + "." : "  Then open your dev server on one of: " + origins.join(", "),
    "  A different origin is one more add away: lahe add " + options.target + " --origin <origin>"
  ];
}

function whereItIs(report: AddReport): readonly string[] {
  if (report.served) return servedLines(report);
  return report.placed === null ? appLines(report) : pageLines(report, report.placed);
}

export function addText(report: AddReport): string {
  const { options, recorded, reuseWhy, tag, served, placed } = report;
  const beside = placed === null ? "  (your app serves this)" : "  (copied beside the page, refreshed every run)";
  const lines = [
    "lahe add: " + report.target,
    "",
    "  review    " + recorded.id + "  (" + (reuseWhy ?? "minted just now") + ")",
    "  session   " + report.session,
    "  folder    " + report.reviewDir,
    "  library   " + (served ? LIBRARY_PATH : tag.src),
    "  fallback  " + (served ? tag.src + "  (the helper; the page's own server serves the library first)" : tag.fallback + beside),
    "  helper    " + tag.helper + serverNote(recorded),
    "  origin    " + report.originNote,
    ...(report.onlyThisPage ? ["  scope     only this page; other pages in its folder are served without the rail (--only)"] : []),
    ...(options.source === null ? [] : ["  source    " + options.source]),
    "",
    ...whereItIs(report),
    ...restartLines(recorded)
  ];
  if (options.source !== null) {
    lines.push("", "  Source hint recorded: " + options.source, "  An agent edits that, not this page, when this page is build output.");
  }
  return lines.join("\n") + "\n";
}
