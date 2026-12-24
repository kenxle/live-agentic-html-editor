/*
 * read-when: Editing a table cell, a term or a caption goes wrong.
 */

import { PLACEMENT } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import { firstWords } from "../../../domain/text.ts";
import { mark } from "../protection/protect.ts";
import { attempt } from "./attempt.ts";
import { createSittingReader } from "./block-reading.ts";
import { writeBreakIn } from "./block-writes.ts";
import type { EditRecords } from "./edit-records.ts";
import { createEditSession } from "./edit-session.ts";
import { WORDS_SAID, writingAfter } from "./edit-words.ts";
import { createOpenBlocks } from "./open-blocks.ts";
import { createOpenEdit } from "./open-edit.ts";
import type { EditingHost, OpenEditing } from "./open-editing.ts";

export function openCellEdit(options: {
  readonly host: EditingHost;
  readonly records: EditRecords;
  readonly item: Item;
  readonly isNew: boolean;
  readonly block: Element;
}): OpenEditing {
  const { host, records, item, isNew, block } = options;
  const blocks = createOpenBlocks({ anchor: block, placement: PLACEMENT.AFTER_ANCHOR, added: [] });
  const reader = createSittingReader(blocks, block.tagName.toLowerCase());
  const session = createEditSession({
    item,
    isNew,
    start: {
      before: { text: item.before, html: item.before_html },
      anchorTag: "",
      isContainer: false,
      hadRunFields: false,
      hasUnseenRun: false
    },
    opened: reader.read(),
    records
  });
  const breakAt = (range: Range, isLine: boolean): void => {
    writeBreakIn(blocks.anchor(), range, isLine, host.view);
    blocks.touchAll();
  };
  const edit = createOpenEdit({
    host,
    session,
    blocks,
    reader,
    element: block,
    kind: {
      isRunHost: false,
      editable: blocks.anchor,
      units: { unitAt: blocks.blockAt, unitBeside: () => null },
      allows: () => true,
      clear: () => undefined,
      enter: (range, isLine) => {
        edit.history.change();
        breakAt(range, isLine);
        edit.afterWrite();
      },
      breakAt,
      save: () => {
        session.key(reader.read());
      },
      shortcut: () => false,
      keydown: () => false
    }
  });
  attempt(() => {
    mark(block, { reason: "edit", item: item.id });
  }, undefined);

  return {
    ...edit,
    session,
    begin: () => {
      host.say(writingAfter(firstWords(block.textContent, WORDS_SAID)));
      edit.focus();
    },
    changed: blocks.all,
    keyup: () => undefined,
    setType: () => false,
    removeAtCaret: () => false,
    writeAfter: () => undefined,
    bar: () => ({ mode: "legacy", type: null, remove: "block", notice: null }),
    blankUnit: () => null,
    flush: () => undefined,
    leave: ({ isLeaving }) => {
      const outcome = session.commit(reader.read(), { isLeaving });
      if (outcome.kind !== "refused" || isLeaving) edit.giveBack();
      return outcome;
    },
    drop: edit.giveBack,
    report: () => ({ mode: "legacy" })
  };
}
