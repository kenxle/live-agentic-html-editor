/*
 * read-when: A style preview test needs a page whose sheets answer when the test says so.
 */

import type { DocumentStyleId } from "../../../../../src/browser/review-layer/rail/installed-styles.ts";
import type { PageStyles, PreviewSheet, ReadingPositions } from "../../../../../src/browser/review-layer/rail/style-preview.ts";

export interface FakeSheet extends PreviewSheet {
  readonly answer: (loaded: boolean) => void;
  dropped: boolean;
  drop: () => void;
}

export interface FakePage {
  readonly styles: PageStyles;
  readonly positions: ReadingPositions<number>;
  readonly sheets: FakeSheet[];
  readonly screen: () => string;
  readonly steps: string[];
  readonly restored: (number | null)[];
  house: boolean;
  documentId: DocumentStyleId;
  holdFonts: boolean;
  releaseFonts: () => void;
}

export function fakePage(documentId: DocumentStyleId): FakePage {
  const sheets: FakeSheet[] = [];
  const steps: string[] = [];
  const restored: (number | null)[] = [];
  const waiting: (() => void)[] = [];
  let shown: string | null = null;
  let captured = 0;

  const page: FakePage = {
    sheets,
    steps,
    restored,
    house: true,
    documentId,
    holdFonts: false,
    screen: () => shown ?? page.documentId,
    releaseFonts: () => {
      for (const release of waiting.splice(0)) release();
    },
    positions: {
      capture: () => {
        captured += 1;
        return captured;
      },
      restore: (position) => {
        restored.push(position);
      }
    },
    styles: {
      usesHouseStyle: () => page.house,
      documentStyle: () => page.documentId,
      load: (id, answered) => {
        const sheet: FakeSheet = {
          id,
          dropped: false,
          answer: (loaded) => {
            assertLive(sheet);
            answered(loaded);
          },
          drop: () => {
            sheet.dropped = true;
            steps.push("drop " + id);
          }
        };
        sheets.push(sheet);
        steps.push("load " + id);
        return sheet;
      },
      show: (sheet) => {
        shown = sheet ? sheet.id : "international";
        steps.push("show " + (sheet ? sheet.id : "international"));
      },
      showDocument: () => {
        shown = null;
        steps.push("show document");
      },
      fontsReady: () =>
        page.holdFonts
          ? new Promise<void>((resolve) => {
              waiting.push(resolve);
            })
          : Promise.resolve(),
      marks: () => ({ previewLinks: shown === null ? 0 : 1, disabledDocumentLinks: 0 })
    }
  };
  return page;
}

function assertLive(sheet: FakeSheet): void {
  if (sheet.dropped) throw new Error("a dropped sheet must never answer: " + sheet.id);
}
