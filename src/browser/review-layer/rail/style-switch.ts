/*
 * read-when: Changing how the style switch is put together for a page.
 */

import { createStyleList } from "./installed-styles.ts";
import type { DocumentStyleId, StyleList } from "./installed-styles.ts";
import { createKeptStyle } from "./kept-style.ts";
import { createPageStyles } from "./page-styles.ts";
import { createReadingPositions } from "./reading-position.ts";
import { createStylePreview } from "./style-preview.ts";
import type { StylePreview } from "./style-preview.ts";

export { RESERVED_ID as HOUSE_ID, RESERVED_NAME as HOUSE_NAME, isHexColour } from "../../../contract/style-rules.ts";

export interface StyleSwitchOptions {
  readonly document: Document;
  readonly window: Window;
  readonly reviewId: string;
  readonly pagePath: () => string;
  readonly blocks: () => readonly { readonly el: Element }[];
  readonly nameOf: (id: DocumentStyleId) => string | null;
}

export interface StyleSwitch extends StylePreview {
  fetchList: () => Promise<StyleList>;
}

export function createStyleSwitch(options: StyleSwitchOptions): StyleSwitch {
  const { document: doc, window: win, reviewId, pagePath, blocks, nameOf } = options;
  const preview = createStylePreview({
    page: createPageStyles(doc),
    positions: createReadingPositions(win, () => blocks().map((block) => block.el)),
    kept: createKeptStyle(() => win.localStorage, reviewId, pagePath),
    nameOf
  });
  const fetchList = createStyleList({
    baseAddress: () => doc.baseURI,
    fetch: (address, request) => win.fetch(address, request)
  });
  return { ...preview, fetchList };
}
