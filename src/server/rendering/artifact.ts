/*
 * read-when: Changing what is written to the state folder for a Markdown page, or what a saved copy of it needs beside it.
 */

import fs from "node:fs";
import path from "node:path";
import { createServerLog } from "../store/server-log.ts";
import { assertNotSymlink, ensureReviewArtifactsRoot, writeAtomic } from "../store/state-dir.ts";
import { FONT_ASSET_DIR, FONT_ASSETS, FONT_SOURCE_DIR, MERMAID_ASSET, MERMAID_SOURCE } from "./doc-style.ts";
import { createRegistry } from "./markdown-links.ts";
import type { Mount } from "./markdown-links.ts";
import { artifactPath, assetPrefix, ownMounts, sourceFolder } from "./markdown-source.ts";
import { renderPage } from "./markdown.ts";
import { placeFile } from "./place-beside.ts";
import { clean } from "./style-check.ts";
import { copyBeside } from "./styles.ts";

export interface ArtifactOptions {
  readonly noFollow?: boolean | undefined;
  readonly background?: boolean | undefined;
}

export interface WrittenArtifact {
  readonly target: string;
  readonly assetPrefix: string;
  readonly assetRoot: string;
  readonly linkMounts: readonly Mount[];
  readonly linked: readonly string[];
  readonly linkFilesPast: number;
}

const said = new Set<string>();

function sayOnce(dir: string, line: string): void {
  const key = path.resolve(dir) + "\u0000" + line;
  if (said.has(key)) return;
  said.add(key);
  try {
    createServerLog({ dir })(line);
  } catch {
    return;
  }
}

function placeAssets(folder: string, mermaid: boolean): void {
  if (mermaid) placeFile(path.join(folder, MERMAID_ASSET), MERMAID_SOURCE);
  const fonts = path.join(folder, FONT_ASSET_DIR);
  assertNotSymlink(fonts);
  fs.mkdirSync(fonts, { recursive: true });
  for (const name of FONT_ASSETS) placeFile(path.join(fonts, name), path.join(FONT_SOURCE_DIR, name));
}

export function writeArtifact(
  dir: string,
  sessionId: string,
  source: string,
  options: ArtifactOptions = {}
): WrittenArtifact {
  ensureReviewArtifactsRoot(dir, sessionId);
  const target = artifactPath(dir, sessionId, source);
  const prefix = assetPrefix(source);
  const registry = createRegistry({ mounts: ownMounts(prefix, sourceFolder(source)) });
  const page = renderPage(source, {
    assetPrefix: prefix,
    links: registry,
    noFollow: options.noFollow === true,
    background: options.background === true
  });
  if (page.note !== null) sayOnce(dir, "markdown: " + page.note);
  const folder = path.dirname(target);
  placeAssets(folder, page.mermaid);
  if (page.styleId !== null) {
    try {
      copyBeside(dir, page.styleId, folder);
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      sayOnce(dir, "could not copy style " + page.styleId + " beside " + target + ": " + clean(why));
    }
  }
  writeAtomic(target, page.html);
  return {
    target,
    assetPrefix: prefix,
    assetRoot: path.dirname(path.resolve(source)),
    linkMounts: [...registry.added],
    linked: [...registry.linked],
    linkFilesPast: registry.past
  };
}
