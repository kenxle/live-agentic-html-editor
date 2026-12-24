/*
 * read-when: Changing src/browser/review-layer/review/choices.ts, or when one of these tests fails.
 * not-for: Choice buttons on a real page; see test/browser/choice_buttons.spec.js.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { isWriting } from "../../../../../src/browser/review-layer/editing/write-epoch.ts";
import { GROUP, createRegistry } from "../../../../../src/browser/review-layer/listeners.ts";
import { REFUSAL, chipDetail, createChoices, judge } from "../../../../../src/browser/review-layer/review/choices.ts";
import type { ChoiceEvent, ChoiceGate, Choices } from "../../../../../src/browser/review-layer/review/choices.ts";
import { CHOICE_TOKEN_RULE } from "../../../../../src/contract/choice.ts";
import type { Failure } from "../../../../../src/contract/failures.ts";
import { STATE } from "../../../../../src/contract/record.ts";
import { REPLY_STATUS } from "../../../../../src/contract/replies.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { folded } from "../../../domain/support/items.ts";
import { FakeDocument, FakeElement } from "../support/fake-page.ts";

const REVIEW = "choice-review";
const OPEN_GATE: ChoiceGate = { pickMode: false, editing: false, editState: false, mayWrite: true, presenting: false };

export function domTypesFit(doc: Document, win: Window): Choices<Element> {
  return createChoices<Element>({
    document: doc,
    window: win,
    isDocument: true,
    store: { read: () => [], write: () => null },
    reviewId: REVIEW,
    page: () => ({}),
    gate: () => OPEN_GATE,
    headingFor: (el) => el.tagName
  });
}

interface ButtonSpec {
  readonly value?: string;
  readonly text?: string;
  readonly chosen?: boolean;
}

function group(doc: FakeDocument, name: string | null, buttons: readonly (ButtonSpec | string)[], question = ""): FakeElement {
  const attributes = { class: "choice", ...(name === null ? {} : { "data-choice": name }) };
  const made = doc.element("div", attributes);
  if (question !== "") made.append(doc.element("p", { class: "choice-q" }, question));
  for (const one of buttons) {
    const spec = typeof one === "string" ? { value: one } : one;
    made.append(
      doc.element(
        "button",
        {
          ...(spec.value === undefined ? {} : { value: spec.value }),
          ...(spec.chosen === true ? { "data-chosen": "" } : {})
        },
        spec.text ?? spec.value ?? ""
      )
    );
  }
  doc.body.append(made);
  return made;
}

function buttonIn(made: FakeElement, value: string): FakeElement {
  const found = made.querySelectorAll("button").find((button) => button.getAttribute("value") === value);
  assert.ok(found);
  return found;
}

interface Target {
  readonly handlers: Map<string, (event: ChoiceEvent) => void>;
  addEventListener(type: string, handler: (event: ChoiceEvent) => void): void;
  removeEventListener(type: string): void;
}

function target(): Target {
  const handlers = new Map<string, (event: ChoiceEvent) => void>();
  return {
    handlers,
    addEventListener: (type, handler) => {
      handlers.set(type, handler);
    },
    removeEventListener: (type) => {
      handlers.delete(type);
    }
  };
}

interface Harness {
  readonly doc: FakeDocument;
  readonly choices: Choices<FakeElement>;
  readonly records: Item[];
  readonly writes: Item[];
  readonly posts: [Item, unknown][];
  readonly pressed: Item[];
  readonly chips: Failure[];
  readonly cleared: string[];
  readonly onDocument: Target;
  readonly onWindow: Target;
  gate: ChoiceGate;
  down(el: unknown): void;
  click(el: unknown, prevented?: boolean): boolean;
}

interface HarnessOptions {
  readonly isDocument?: boolean;
  readonly noWindow?: boolean;
  readonly build?: (doc: FakeDocument) => void;
}

function harness(options: HarnessOptions = {}): Harness {
  const doc = new FakeDocument();
  options.build?.(doc);
  const records: Item[] = [];
  const writes: Item[] = [];
  const posts: [Item, unknown][] = [];
  const pressed: Item[] = [];
  const chips: Failure[] = [];
  const cleared: string[] = [];
  const onDocument = target();
  const onWindow = target();
  const registry = createRegistry();
  const choices = createChoices<FakeElement>({
    document: {
      ...onDocument,
      querySelectorAll: (selector) => doc.querySelectorAll(selector)
    },
    window: options.noWindow === true ? null : onWindow,
    isDocument: options.isDocument ?? true,
    store: {
      read: (reviewId) => (reviewId === REVIEW ? records : []),
      write: (reviewId, item) => {
        assert.equal(reviewId, REVIEW);
        writes.push({ ...item });
        const at = records.findIndex((one) => one.id === item.id);
        records.splice(at === -1 ? records.length : at, 1, { ...item });
      }
    },
    reviewId: REVIEW,
    page: () => ({ origin: "file://", path: "notes.html", title: "Notes", seq: 3, source_hint: "notes.md" }),
    sync: { recordItem: (item, how) => posts.push([{ ...item }, how]) },
    rail: { failures: { add: (failure) => chips.push(failure), clear: (code) => cleared.push(code) } },
    gate: () => made.gate,
    headingFor: () => "Lessons",
    listeners: { registry, group: GROUP.CHOICES },
    onPress: (item) => pressed.push(item)
  });
  const made: Harness = {
    doc,
    choices,
    records,
    writes,
    posts,
    pressed,
    chips,
    cleared,
    onDocument,
    onWindow,
    gate: OPEN_GATE,
    down(el) {
      const from = options.noWindow === true ? onDocument : onWindow;
      from.handlers.get("pointerdown")?.({ target: el, defaultPrevented: false, preventDefault: () => null });
    },
    click(el, prevented = false) {
      let stopped = false;
      onDocument.handlers.get("click")?.({
        target: el,
        defaultPrevented: prevented,
        preventDefault: () => {
          stopped = true;
        }
      });
      return stopped;
    }
  };
  choices.arm();
  choices.bind();
  return made;
}

function yesNo(extra: Partial<HarnessOptions> = {}): Harness & { readonly made: FakeElement } {
  let made: FakeElement | null = null;
  const h = harness({
    ...extra,
    build: (doc) => {
      made = group(doc, "lesson", ["promote", "discard"], "Promote this lesson?");
    }
  });
  const found: FakeElement | null = made;
  assert.ok(found);
  return Object.assign(h, { made: found });
}

function last(h: Harness): Item {
  const item = h.records[h.records.length - 1];
  assert.ok(item);
  return item;
}

test("the refusal reasons", () => {
  assert.deepEqual(REFUSAL, {
    NO_NAME: "no-name",
    BAD_NAME: "bad-name",
    DUPLICATE: "duplicate",
    TOO_FEW: "too-few-buttons",
    NESTED: "nested-buttons",
    BAD_VALUE: "bad-value",
    SAME_VALUE: "same-value",
    TWO_CHOSEN: "two-chosen"
  });
});

test("judge refuses for the first check that fails, with its sentence", () => {
  const doc = new FakeDocument();
  const none = new Map<string, number>();
  const verdict = (made: FakeElement, counts: ReadonlyMap<string, number> = none): [string | null, string | null] => {
    const got = judge(made, counts);
    return [got.refusal, got.detail];
  };
  assert.deepEqual(verdict(group(doc, null, [])), ["no-name", "it has no data-choice name"]);
  assert.deepEqual(verdict(group(doc, "", [])), ["no-name", "it has no data-choice name"]);
  const long = "bad name " + "x".repeat(60);
  assert.deepEqual(verdict(group(doc, long, [])), [
    "bad-name",
    'its name "' + long.slice(0, 39) + "…" + '" is not ' + CHOICE_TOKEN_RULE
  ]);
  assert.deepEqual(verdict(group(doc, "twin", []), new Map([["twin", 2]])), ["duplicate", "2 groups on this page are named twin"]);
  const nested = group(doc, "nested", ["a"]);
  nested.append(doc.element("p", {}, doc.element("button", { value: "b" }, "b")));
  assert.deepEqual(verdict(nested), [
    "nested-buttons",
    "its buttons must sit directly inside the group, not wrapped in a paragraph or another element"
  ]);
  assert.deepEqual(verdict(group(doc, "one", ["a"])), ["too-few-buttons", "it has only one button"]);
  assert.deepEqual(verdict(group(doc, "zero", [])), ["too-few-buttons", "it has no buttons"]);
  assert.deepEqual(verdict(group(doc, "v1", [{ text: "  Keep\n it " }, "b"])), ["bad-value", 'the button "Keep it" has no value']);
  assert.deepEqual(verdict(group(doc, "v2", [{ value: "", text: "K" }, "b"])), ["bad-value", 'the button "K" has no value']);
  assert.deepEqual(verdict(group(doc, "v3", ["a", { value: "no good", text: "No" }])), [
    "bad-value",
    'the button "No" has the value "no good", which is not ' + CHOICE_TOKEN_RULE
  ]);
  assert.deepEqual(verdict(group(doc, "same", ["a", "a"])), ["same-value", "two buttons have the value a"]);
  assert.deepEqual(verdict(group(doc, "chosen", [{ value: "a", chosen: true }, { value: "b", chosen: true }])), [
    "two-chosen",
    "more than one button carries data-chosen"
  ]);
  const good = judge(group(doc, "good", [{ value: "a", chosen: true }, "b"]), none);
  assert.deepEqual([good.name, good.refusal, good.detail], ["good", null, null]);
});

test("the chip names each refused group by name, question or neither, saying a line once", () => {
  const doc = new FakeDocument();
  const long = "q".repeat(80);
  const verdicts = [
    group(doc, "one", ["a"]),
    group(doc, null, [], long),
    group(doc, null, []),
    group(doc, null, []),
    group(doc, "fine", ["a", "b"])
  ].map((made) => judge(made, new Map()));
  assert.equal(
    chipDetail(verdicts),
    [
      "The choice one: it has only one button.",
      'The choice asking "' + long.slice(0, 59) + "…" + '": it has no data-choice name.',
      "A choice with no name or question: it has no data-choice name."
    ].join("\n")
  );
});

test("off a document page arm writes nothing, raises and clears no chip, and no press is heard", () => {
  const h = yesNo({ isDocument: false });
  h.doc.body.append(group(h.doc, null, []));
  assert.deepEqual(h.choices.arm(), { armed: [], refused: [] });
  assert.equal(h.choices.isDocument(), false);
  assert.deepEqual([h.chips.length, h.cleared.length], [0, 0]);
  assert.equal(h.doc.body.querySelectorAll("div").some((el) => el.hasAttribute("data-lahe-inert")), false);
  h.down(buttonIn(h.made, "promote"));
  assert.equal(h.click(buttonIn(h.made, "promote")), false);
  h.click(buttonIn(h.made, "promote"), true);
  assert.deepEqual(h.choices.counters, { arms: 2, presses: 0, refusedPresses: 0 });
  assert.equal(h.writes.length, 0);
});

test("arm marks refused groups inside one write, clears the mark from armed ones, and raises the chip", () => {
  const h = harness({
    build: (doc) => {
      group(doc, "ok", ["a", "b"]).setAttribute("data-lahe-inert", "same-value");
      group(doc, "short", ["a"]);
      group(doc, "twice", ["a", "b"]);
      group(doc, "twice", ["a", "b"]);
    }
  });
  const marks = (): (string | null)[] => h.doc.body.querySelectorAll(".choice").map((el) => el.getAttribute("data-lahe-inert"));
  assert.deepEqual(marks(), [null, "too-few-buttons", "duplicate", "duplicate"]);
  assert.deepEqual(h.choices.armedNames(), ["ok"]);
  assert.deepEqual(h.choices.refused().map((r) => [r.name, r.refusal]), [
    ["short", "too-few-buttons"],
    ["twice", "duplicate"],
    ["twice", "duplicate"]
  ]);
  assert.equal(h.chips[0]?.code, "CHOICE_GROUP_INERT");
  assert.equal(
    h.chips[0].detail,
    "The choice short: it has only one button.\nThe choice twice: 2 groups on this page are named twice."
  );

  const inside: boolean[] = [];
  const short = h.doc.body.querySelectorAll(".choice")[1];
  assert.ok(short);
  short.removeAttribute("data-lahe-inert");
  let writes = 0;
  for (const el of h.doc.body.querySelectorAll(".choice")) {
    const set = el.setAttribute.bind(el);
    el.setAttribute = (name, value) => {
      writes += 1;
      inside.push(isWriting());
      set(name, value);
    };
  }
  const got = h.choices.arm();
  assert.deepEqual([writes, inside], [1, [true]], "an attribute already right is not written again");
  assert.equal(got.armed.length, 1);
  assert.equal(got.refused.length, 3);
});

test("with no refused group arm clears the chip", () => {
  const h = yesNo();
  assert.deepEqual(h.cleared, ["CHOICE_GROUP_INERT"]);
  assert.equal(h.chips.length, 0);
});

test("bind listens for pointerdown on the window and click on the document, once, and unbind lets go", () => {
  const h = yesNo();
  assert.deepEqual([[...h.onWindow.handlers.keys()], [...h.onDocument.handlers.keys()]], [["pointerdown"], ["click"]]);
  const first = h.onDocument.handlers.get("click");
  h.choices.bind();
  assert.equal(h.onDocument.handlers.get("click"), first);
  h.choices.unbind();
  assert.deepEqual([h.onWindow.handlers.size, h.onDocument.handlers.size], [0, 0]);
  h.choices.bind();
  assert.equal(h.onDocument.handlers.size, 1);
});

test("with no window the pointerdown is heard on the document", () => {
  const h = yesNo({ noWindow: true });
  assert.deepEqual([...h.onDocument.handlers.keys()], ["pointerdown", "click"]);
});

test("a press mints a draft, then the same record ready, both posted as presses", () => {
  const h = yesNo();
  assert.equal(h.click(buttonIn(h.made, "promote")), true);
  assert.equal(h.writes.length, 2);
  const [draft, ready] = h.writes;
  assert.ok(draft && ready);
  assert.equal(draft.kind, "choice");
  assert.deepEqual([draft.state, ready.state], [STATE.DRAFT, STATE.READY]);
  assert.equal(draft.id, ready.id);
  assert.deepEqual(draft.choice, { group: "lesson", answer: "promote" });
  assert.equal(draft.context.quote, "Promote this lesson?");
  assert.equal(draft.context.heading, "Lessons");
  assert.deepEqual(draft.region, {
    ref: { kind: "choice", group: "lesson" },
    label: "choice",
    lost: null,
    accepted_page_texts: [],
    check_reopen: null
  });
  assert.deepEqual(
    [draft.page_origin, draft.page_path, draft.page_title, draft.page_seq, draft.source_hint],
    ["file://", "notes.html", "Notes", 3, "notes.md"]
  );
  assert.deepEqual(h.posts.map(([item, how]) => [item.state, how]), [
    [STATE.DRAFT, { press: true }],
    [STATE.READY, { press: true }]
  ]);
  assert.deepEqual(h.pressed.map((item) => item.state), [STATE.READY]);
  assert.equal(h.choices.counters.presses, 1);
});

test("a press on a handled group is a new record", () => {
  const h = yesNo();
  h.click(buttonIn(h.made, "promote"));
  last(h).state = STATE.HANDLED;
  h.click(buttonIn(h.made, "promote"));
  assert.equal(h.records.length, 2);
});

test("a ready or draft press without a reply: the same answer stores nothing, another rewords the record", () => {
  for (const state of [STATE.READY, STATE.DRAFT]) {
    const h = yesNo();
    h.click(buttonIn(h.made, "promote"));
    last(h).state = state;
    h.click(buttonIn(h.made, "promote"));
    assert.equal(h.writes.length, 2);
    h.click(buttonIn(h.made, "discard"));
    assert.equal(h.writes.length, 3);
    assert.deepEqual([last(h).rev, last(h).state, last(h).choice?.answer], [2, STATE.READY, "discard"]);
    assert.equal(h.choices.counters.presses, 2);
  }
});

test("after not_handled even the same answer continues the thread", () => {
  const h = yesNo();
  h.click(buttonIn(h.made, "promote"));
  last(h).state = STATE.NOT_HANDLED;
  last(h).reply = folded({ status: REPLY_STATUS.NOT_HANDLED });
  h.click(buttonIn(h.made, "promote"));
  assert.deepEqual([h.records.length, last(h).rev, last(h).state, last(h).thread.length], [1, 2, STATE.READY, 1]);
  assert.equal(last(h).choice?.answer, "promote");
});

test("under a question the same answer stores nothing and another continues the thread", () => {
  const h = yesNo();
  h.click(buttonIn(h.made, "promote"));
  const item = last(h);
  item.reply = folded({ status: REPLY_STATUS.QUESTION, text: "which one?" });
  h.click(buttonIn(h.made, "promote"));
  assert.equal(h.writes.length, 2);
  h.click(buttonIn(h.made, "discard"));
  assert.deepEqual([last(h).rev, last(h).thread.length, last(h).reply, last(h).choice?.answer], [2, 1, null, "discard"]);
});

test("a click on the button's text counts, and a group put in after arming is judged at click time", () => {
  const h = yesNo();
  const inside = buttonIn(h.made, "promote").firstChild;
  h.click(inside);
  assert.equal(h.records.length, 1);
  const later = group(h.doc, "later", ["a", "b"]);
  h.click(buttonIn(later, "a"));
  assert.equal(last(h).choice?.group, "later");
  assert.equal(h.choices.counters.arms, 2);
});

test("a click outside an armed group is not a press, and a refused one on it counts nothing", () => {
  const h = yesNo();
  const short = group(h.doc, "short", ["a"]);
  h.click(h.doc.body);
  h.click(null);
  h.click(buttonIn(short, "a"));
  assert.equal(h.writes.length, 0);
  assert.equal(h.choices.counters.refusedPresses, 0);
});

test("a click the page already took is never a press, and counts only on a choice button", () => {
  const h = yesNo();
  assert.equal(h.click(buttonIn(h.made, "promote"), true), false);
  h.click(h.doc.body, true);
  h.click(h.doc.element("button", {}, "other"), true);
  assert.equal(h.writes.length, 0);
  assert.equal(h.choices.counters.refusedPresses, 1);
});

test("the gate at click time refuses the press and counts it", () => {
  const closed: Partial<ChoiceGate>[] = [
    { pickMode: true },
    { editing: true },
    { editState: true },
    { mayWrite: false },
    { presenting: true }
  ];
  for (const change of closed) {
    const h = yesNo();
    h.gate = { ...OPEN_GATE, ...change };
    h.click(buttonIn(h.made, "promote"));
    assert.equal(h.writes.length, 0, JSON.stringify(change));
    assert.equal(h.choices.counters.refusedPresses, 1);
  }
});

function downThenClick(t: TestContext, change: Partial<ChoiceGate>, waitMs: number, downOn: "promote" | "discard"): ReturnType<typeof yesNo> {
  t.mock.timers.enable({ apis: ["Date"], now: 100000 });
  const h = yesNo();
  h.gate = { ...OPEN_GATE, ...change };
  h.down(buttonIn(h.made, downOn));
  h.gate = OPEN_GATE;
  t.mock.timers.tick(waitMs);
  h.click(buttonIn(h.made, "promote"));
  return h;
}

test("what was open when the pointer went down on the button still counts for 2000 ms", (t) => {
  assert.equal(downThenClick(t, { editing: true }, 2000, "promote").writes.length, 0);
});

test("a read-only window at pointer-down refuses the click", (t) => {
  assert.equal(downThenClick(t, { mayWrite: false }, 0, "promote").writes.length, 0);
});

test("after 2000 ms the pointer-down reading is stale", (t) => {
  assert.equal(downThenClick(t, { editing: true }, 2001, "promote").writes.length, 2);
});

test("a pointer-down on another button says nothing about this one", (t) => {
  assert.equal(downThenClick(t, { editing: true }, 0, "discard").writes.length, 2);
});

test("the pointer-down reading is used once", (t) => {
  const h = downThenClick(t, { editing: true }, 0, "promote");
  h.click(buttonIn(h.made, "promote"));
  assert.equal(h.writes.length, 2);
});

test("a value or name the page changed after arming stores nothing", () => {
  const h = yesNo();
  const button = buttonIn(h.made, "promote");
  button.setAttribute("value", "not a token");
  h.click(button);
  button.setAttribute("value", "promote");
  h.made.setAttribute("data-choice", "not a token");
  h.click(button);
  assert.equal(h.writes.length, 0);
  assert.equal(h.choices.counters.presses, 0);
});

test("the counters can be copied as index.js copies them", () => {
  const h = yesNo();
  assert.deepEqual(Object.assign({}, h.choices.counters), { arms: 1, presses: 0, refusedPresses: 0 });
});
