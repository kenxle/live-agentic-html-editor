// read-when: Changing a turn of a card's conversation, or the list of changed files under a name, or when these tests fail.
// not-for: How a turn looks; see test/browser/agent_replies.spec.js.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { fillTurn, setTurnTime } = require("../../src/browser/review-layer/rail/turn.ts");

function element(tag, className, text) {
  const node = {
    tag: tag,
    className: className || "",
    textContent: text === undefined || text === null ? "" : String(text),
    attributes: {},
    children: [],
    id: "",
    setAttribute(name, value) {
      this.attributes[name] = String(value);
    },
    removeAttribute(name) {
      delete this.attributes[name];
    },
    appendChild(child) {
      this.children.push(child);
      return child;
    }
  };
  node.classList = {
    add(name) {
      node.className = (node.className + " " + name).trim();
    }
  };
  return node;
}

const AT = "2026-10-10T11:38:00.000Z";

test("a turn is a caption, who then when, over a bubble of the words", () => {
  const host = element("div");
  const turn = fillTurn(host, element, { side: "agent", who: "claude", at: AT, text: "Done <b>it</b>." });
  assert.equal(host.className, "turn");
  assert.equal(host.attributes["data-side"], "agent");
  assert.deepEqual(host.children, [turn.cap, turn.bubble]);
  assert.deepEqual(turn.cap.children, [turn.who, turn.time]);
  assert.equal(turn.who.tag, "span");
  assert.equal(turn.who.textContent, "claude");
  assert.equal(turn.time.attributes.datetime, AT);
  assert.equal(turn.time.attributes.title, new Date(AT).toLocaleString());
  assert.equal(turn.bubble.textContent, "Done <b>it</b>.", "text, never markup");
  assert.equal(turn.bubble.className, "bubble");
  assert.equal(turn.files, null);
});

test("changed files make the name a button that describes them, and only real paths are listed", () => {
  const names = { cap: "c", who: "w", text: "t", files: "fs", file: "f" };
  const turn = fillTurn(element("div"), element, { side: "you", files: ["a.md", "", 3, null, "b.md"], names });
  assert.equal(turn.who.tag, "button");
  assert.equal(turn.who.attributes.type, "button");
  assert.equal(turn.who.attributes["aria-describedby"], turn.files.id);
  assert.equal(turn.files.attributes.role, "tooltip");
  assert.deepEqual(turn.files.children.map((child) => child.textContent), ["Changed 2 files", "a.md", "b.md"]);
  assert.deepEqual(turn.files.children.map((child) => child.className), ["turn__fileshead", "turn__file f", "turn__file f"]);
  const one = fillTurn(element("div"), element, { side: "you", files: ["a.md"] });
  assert.equal(one.files.children[0].textContent, "Changed 1 file");
  assert.notEqual(one.files.id, turn.files.id, "each list has its own id");
});

test("a turn with no time has none, and a bubble handed in is used as it is", () => {
  const bubble = element("textarea", "note");
  const turn = fillTurn(element("div"), element, { side: "you", bubble, names: { text: "mine" } });
  assert.equal(turn.time, null);
  assert.equal(turn.bubble, bubble);
  assert.equal(bubble.className, "note bubble mine");
});

test("a caption's time is rewritten in place, and cleared with no time", () => {
  const time = element("time");
  setTurnTime(time, AT);
  assert.equal(time.attributes.datetime, AT);
  setTurnTime(time, null);
  assert.deepEqual(time.attributes, {});
  assert.equal(time.textContent, "");
  setTurnTime(time, "not a time");
  assert.equal(time.attributes.title, undefined);
});
