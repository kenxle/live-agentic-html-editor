/*
 * read-when: Writing a test that needs a realistic record, or when a fixture's shape stops matching what the recorder makes.
 */

import type { JsonObject } from "../../../src/contract/json-object.ts";
import { KIND, PLACEMENT, STATE, emptyContext, emptyRegion } from "../../../src/contract/record.ts";
import { REPLY_STATUS } from "../../../src/contract/replies.ts";
import type { Item, Kind, LostAnchor, Region, RegionRef, RunBlock, SourceHint } from "../../../src/contract/record.ts";
import { NEW_BLOCKS_MAX } from "../../../src/contract/run-limits.ts";
import { bumpRev, newItem } from "../../../src/domain/item-revisions.ts";
import type { NewItemInput } from "../../../src/domain/item-revisions.ts";
import { REVERT_EDIT, revertOf } from "../../../src/domain/revert.ts";
import type { RunRefusalCode } from "../../../src/domain/run-check.ts";
import { buildRunAfter, runChangeText } from "../../../src/domain/run-record.ts";

export const FIXED_AT = "2026-08-12T00:00:00.000Z";

export interface FixturePage {
  readonly origin: string;
  readonly path: string;
  readonly title: string | null;
  readonly seq: number | null;
  readonly source_hint: SourceHint | null;
}

export const DEFAULT_PAGE: FixturePage = {
  origin: "http://localhost:7817",
  path: "/fixture",
  title: "Fixture page",
  seq: 1,
  source_hint: null
};

export interface FixtureOptions {
  readonly seed?: string;
  readonly page?: Partial<FixturePage> | null;
}

export type ItemOverrides = Partial<NewItemInput>;
export type RunOverrides = Omit<ItemOverrides, "new_blocks"> & { readonly new_blocks?: readonly RunBlock[] | null };

export interface RunFixture {
  readonly name: string;
  readonly item: Item;
  readonly after: string;
  readonly change: string;
}

export interface ForgedRun {
  readonly name: string;
  readonly code: RunRefusalCode;
  readonly item: JsonObject;
}

export interface Fixtures {
  readonly FIXED_AT: string;
  readonly page: FixturePage;
  edit(overrides?: ItemOverrides): Item;
  editRewordedTwice(overrides?: ItemOverrides): Item;
  formatOnly(overrides?: ItemOverrides): Item;
  deletion(overrides?: ItemOverrides): Item;
  comment(overrides?: ItemOverrides): Item;
  note(overrides?: ItemOverrides): Item;
  draftComment(overrides?: ItemOverrides): Item;
  lostAnchor(overrides?: ItemOverrides): Item;
  oneOfEach(): Item[];
  manyEdits(n: number): Item[];
  acrossPages(): Item[];
  runItem(overrides?: RunOverrides): Item;
  runFixtures(): RunFixture[];
  forgedRuns(): ForgedRun[];
  oldShapeNested(): Item;
  proofreadQuestion(): Item;
}

interface FixtureRef extends RegionRef {
  readonly id: string;
  readonly probe: null;
  readonly fingerprint?: { readonly tag: string };
}

const WORKED_BLOCKS: readonly RunBlock[] = [
  { tag: "h2", html: "What the chat window cost me zqxcanary" },
  { tag: "p", html: "I lost my place <strong>every</strong> time zqxcanary" },
  { tag: "ul", html: "<li>scrolling</li><li>re-asking zqxcanary</li>" }
];

function region(ref: FixtureRef, label: string, lost: LostAnchor | null = null): Region {
  return { ...emptyRegion(), ref, label, lost };
}

function anchorRegion(tag: string, label = "Fixture anchor"): Region {
  return region({ id: "ref_anchor_" + tag, probe: null, fingerprint: { tag } }, label);
}

export function createFixtures(options: FixtureOptions = {}): Fixtures {
  const page: FixturePage = { ...DEFAULT_PAGE, ...options.page };
  const prefix = options.seed || "fx";
  let count = 0;

  function nextId(kind: string): string {
    count += 1;
    return "itm_" + prefix + "_" + kind + "_" + String(count);
  }

  function base(kind: Kind, fields: ItemOverrides, on: FixturePage = page): Item {
    return newItem({
      id: nextId(kind),
      state: STATE.READY,
      created_at: FIXED_AT,
      updated_at: FIXED_AT,
      page_origin: on.origin,
      page_path: on.path,
      page_title: on.title,
      page_seq: on.seq,
      source_hint: on.source_hint,
      region: region({ id: "ref_" + kind, probe: null }, "Fixture region"),
      ...fields,
      kind
    });
  }

  function edit(overrides: ItemOverrides = {}): Item {
    return base(KIND.EDIT, {
      before: "The trainer writes the plan every week.",
      after: "The trainer writes the plan each week.",
      before_html: "<p>The trainer writes the plan every week.</p>",
      after_html: "<p>The trainer writes the plan each week.</p>",
      change: "every -> each",
      ...overrides
    });
  }

  function editRewordedTwice(overrides: ItemOverrides = {}): Item {
    const first = edit({
      before: "The trainer writes the plan every week.",
      after: "The trainer writes the plan each week.",
      ...overrides
    });
    return bumpRev(bumpRev(first, { after: "The trainer writes a plan each week." }), {
      after: "The trainer writes one plan a week."
    });
  }

  function formatOnly(overrides: ItemOverrides = {}): Item {
    return base(KIND.FORMAT_ONLY, {
      before: "This part matters.",
      after: "This part matters.",
      before_html: "<p>This part matters.</p>",
      after_html: "<p>This part <strong>matters</strong>.</p>",
      change: "emphasized 'matters'",
      ...overrides
    });
  }

  function deletion(overrides: ItemOverrides = {}): Item {
    return base(KIND.DELETE, {
      before: "This whole paragraph should go.",
      before_html: "<p>This whole paragraph should go.</p>",
      after: null,
      change: "deleted the paragraph",
      ...overrides
    });
  }

  function comment(overrides: ItemOverrides = {}): Item {
    return base(KIND.COMMENT, {
      note: "This says the opposite of the heading above it.",
      context: { ...emptyContext(), quote: "The trainer writes the plan every week." },
      ...overrides
    });
  }

  function note(overrides: ItemOverrides = {}): Item {
    return base(KIND.NOTE, { note: "The whole flow feels one step too long.", ...overrides });
  }

  function draftComment(overrides: ItemOverrides = {}): Item {
    return comment({ state: STATE.DRAFT, note: "half a th", ...overrides });
  }

  function lostAnchor(overrides: ItemOverrides = {}): Item {
    const lost = { code: "ANCHOR_NOT_FOUND", reason: "no candidate matched", at: FIXED_AT };
    return edit({ region: region({ id: "ref_gone", probe: null }, "Fixture region", lost), ...overrides });
  }

  function oneOfEach(): Item[] {
    return [edit(), editRewordedTwice(), formatOnly(), deletion(), comment(), note(), draftComment(), lostAnchor()];
  }

  function manyEdits(n: number): Item[] {
    return [...Array(n).keys()].map((index) => {
      const number = String(index + 1);
      const before = "Paragraph " + number + " as the page shipped it.";
      const after = "Paragraph " + number + " as the reviewer wants it.";
      return edit({
        before,
        after,
        before_html: "<p>" + before + "</p>",
        after_html: "<p>" + after + "</p>",
        region: region({ id: "ref_p" + number, probe: null }, "Paragraph " + number)
      });
    });
  }

  function acrossPages(): Item[] {
    return ["/", "/clients", "/plans"].map((path, index) =>
      base(
        KIND.COMMENT,
        { note: "Something to fix on " + path, context: { ...emptyContext(), quote: "Text on " + path } },
        { ...DEFAULT_PAGE, path, title: "Page " + path, seq: index + 1 }
      )
    );
  }

  function runItem(overrides: RunOverrides = {}): Item {
    const { new_blocks: given, ...rest } = overrides;
    const blocks = given === undefined ? [{ tag: "p", html: "A new paragraph zqxcanary" }] : given;
    const anchor = rest.anchor_after_html === undefined ? "What changed" : rest.anchor_after_html;
    const built = buildRunAfter(anchor, blocks);
    const item = base(rest.kind ?? KIND.EDIT, {
      before: "What changed",
      before_html: "What changed",
      anchor_after_html: anchor,
      anchor_tag_after: null,
      placement: PLACEMENT.AFTER_ANCHOR,
      region: anchorRegion("p"),
      after_html: built.after_html,
      after: built.after,
      ...(blocks === null ? {} : { new_blocks: blocks }),
      ...rest
    });
    if (rest.change === undefined) item.change = runChangeText(item);
    return item;
  }

  function worked(): Item {
    return runItem({ new_blocks: WORKED_BLOCKS });
  }

  function runFixtures(): RunFixture[] {
    const out: RunFixture[] = [];
    const add = (name: string, item: Item, after: string, change: string): void => {
      out.push({ name, item, after, change });
    };

    add(
      "worked example",
      worked(),
      "What changed\n\nWhat the chat window cost me zqxcanary\n\nI lost my place every time zqxcanary\n\nscrolling\n\nre-asking zqxcanary",
      "Added 3 blocks after this paragraph: h2, p, ul. Their words are in new_blocks."
    );

    add(
      "split tail, no typing",
      runItem({
        before: "First half zqxcanary. Second half zqxcanary.",
        before_html: "First half zqxcanary. Second half zqxcanary.",
        anchor_after_html: "First half zqxcanary.",
        new_blocks: [{ tag: "p", html: "Second half zqxcanary.", from_anchor: true }]
      }),
      "First half zqxcanary.\n\nSecond half zqxcanary.",
      "Split this paragraph in two after the anchor's new end. The second part is new_blocks[0], marked from_anchor."
    );

    add(
      "split tail, with typing",
      runItem({
        before: "First half zqxcanary. Second half zqxcanary.",
        before_html: "First half zqxcanary. Second half zqxcanary.",
        anchor_after_html: "First half zqxcanary.",
        new_blocks: [
          { tag: "p", html: "Second half zqxcanary.", from_anchor: true },
          { tag: "p", html: "Typed after the split zqxcanary" }
        ]
      }),
      "First half zqxcanary.\n\nSecond half zqxcanary.\n\nTyped after the split zqxcanary",
      "Split this paragraph in two after the anchor's new end. The second part is new_blocks[0], marked from_anchor. " +
        "Added 1 block after this paragraph: p. Its words are in new_blocks."
    );

    add(
      "tag-only change",
      runItem({
        kind: KIND.FORMAT_ONLY,
        before: "Plain words zqxcanary",
        before_html: "Plain words zqxcanary",
        anchor_after_html: "Plain words zqxcanary",
        anchor_tag_after: "h2",
        new_blocks: []
      }),
      "Plain words zqxcanary",
      "Changed this paragraph to h2."
    );

    add(
      "tag change with new words",
      runItem({
        before: "Old words zqxcanary",
        before_html: "Old words zqxcanary",
        anchor_after_html: "New words zqxcanary",
        anchor_tag_after: "h3",
        new_blocks: []
      }),
      "New words zqxcanary",
      "Reworded this paragraph; its new markup is in anchor_after_html. Changed this paragraph to h3."
    );

    add(
      "paragraph turned into a list",
      runItem({
        kind: KIND.FORMAT_ONLY,
        before: "Item words zqxcanary",
        before_html: "Item words zqxcanary",
        anchor_after_html: "<li>Item words zqxcanary</li>",
        anchor_tag_after: "ul",
        new_blocks: []
      }),
      "Item words zqxcanary",
      "Changed this paragraph to ul."
    );

    add(
      "item added to an existing list",
      runItem({
        before: "one zqxcanary",
        before_html: "<li>one zqxcanary</li>",
        anchor_after_html: "<li>one zqxcanary</li><li>two zqxcanary</li>",
        new_blocks: [],
        region: anchorRegion("ul")
      }),
      "one zqxcanary\n\ntwo zqxcanary",
      "Reworded this list; its new markup is in anchor_after_html."
    );

    add(
      "start of container",
      runItem({
        before: "",
        before_html: "",
        anchor_after_html: "",
        placement: PLACEMENT.START_OF_CONTAINER,
        new_blocks: [
          { tag: "h2", html: "Notes zqxcanary" },
          { tag: "p", html: "First thought zqxcanary" }
        ],
        region: anchorRegion("main", "Markdown document")
      }),
      "Notes zqxcanary\n\nFirst thought zqxcanary",
      "Added 2 blocks at the start of the page: h2, p. Their words are in new_blocks."
    );

    const first = runItem({ new_blocks: [{ tag: "p", html: "An earlier run zqxcanary" }] });
    const laterBlocks = [
      { tag: "p", html: "An earlier run zqxcanary" },
      { tag: "p", html: "And a second sitting zqxcanary" }
    ];
    const laterBuilt = buildRunAfter(first.anchor_after_html, laterBlocks);
    const later = bumpRev(first, { new_blocks: laterBlocks, after_html: laterBuilt.after_html, after: laterBuilt.after });
    later.change = runChangeText(later);
    add(
      "with an earlier run in history",
      later,
      "What changed\n\nAn earlier run zqxcanary\n\nAnd a second sitting zqxcanary",
      "Added 2 blocks after this paragraph: p, p. Their words are in new_blocks."
    );

    const back = revertOf({ ...worked(), state: STATE.HANDLED }, { created_at: FIXED_AT });
    back.id = nextId("takeback");
    add(
      "take-back",
      back,
      "What changed",
      REVERT_EDIT + " Remove the blocks in remove_blocks from after this paragraph; the reviewer undid them."
    );

    add(
      "special characters",
      runItem({
        new_blocks: [
          {
            tag: "p",
            html: "Use &lt;b&gt; &amp; *stars* _under_ `code` # not a heading 1. not a list \"straight\" 'quotes' -- dashes zqxcanary"
          }
        ]
      }),
      "What changed\n\nUse &lt;b&gt; &amp; *stars* _under_ `code` # not a heading 1. not a list \"straight\" 'quotes' -- dashes zqxcanary",
      "Added 1 block after this paragraph: p. Its words are in new_blocks."
    );

    return out;
  }

  function sideways(item: Item): JsonObject {
    const placement = "sideways";
    return { ...item, placement, after_history: item.after_history.map((entry) => ({ ...entry, placement })) };
  }

  function forgedRuns(): ForgedRun[] {
    const many = [...Array(NEW_BLOCKS_MAX + 1).keys()].map((index) => ({ tag: "p", html: "Block " + String(index) + " zqxcanary" }));
    const forged = (name: string, code: RunRefusalCode, item: Item): ForgedRun => ({ name, code, item: { ...item } });
    return [
      forged("a script block", "RUN_BLOCK_REFUSED", runItem({ new_blocks: [{ tag: "script", html: "alert(1)" }] })),
      forged("one block too many", "RUN_OVER_CEILING", runItem({ new_blocks: many })),
      { name: "an unknown placement", code: "RUN_PLACEMENT_REFUSED", item: sideways(runItem()) },
      forged(
        "a take-back carrying a run",
        "RUN_TAKEBACK_CARRIES_RUN",
        runItem({ reverts: "itm_earlier", remove_blocks: [{ tag: "p", html: "Placed zqxcanary" }] })
      )
    ];
  }

  function oldShapeNested(): Item {
    return edit({
      before: "Intro",
      after: "Intro\n\nA new line",
      before_html: "Intro",
      after_html: "Intro<p>A new line</p>",
      change: "Added a paragraph after \"Intro\": \"A new line\".",
      region: anchorRegion("h2", "Intro")
    });
  }

  function proofreadQuestion(): Item {
    const item = worked();
    item.reply = {
      status: REPLY_STATUS.QUESTION,
      agent: "fixture-agent",
      reason: null,
      text: "I placed your words as written. Two fixes you may want.",
      files: ["post.md"],
      at: FIXED_AT,
      proofread: true,
      suggestions: [
        { block: 1, from: "place", to: "spot" },
        { block: 0, from: "cost me", to: "cost us" }
      ]
    };
    return item;
  }

  return {
    FIXED_AT,
    page,
    edit,
    editRewordedTwice,
    formatOnly,
    deletion,
    comment,
    note,
    draftComment,
    lostAnchor,
    oneOfEach,
    manyEdits,
    acrossPages,
    runItem,
    runFixtures,
    forgedRuns,
    oldShapeNested,
    proofreadQuestion
  };
}
