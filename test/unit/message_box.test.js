// read-when: Words typed in a card's box are lost, or its Send is on or off wrongly, or these tests fail.
// not-for: How the box looks; see test/browser/one_reply_box.spec.js.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const box = require("../../src/browser/review-layer/rail/tabs/message-box.ts");
const { failure } = require("../../src/contract/failures.ts");

function world() {
  const root = { activeElement: null };
  const writes = [];
  function element(tag, className, text) {
    const attributes = new Map();
    const listeners = {};
    const node = {
      tagName: String(tag).toUpperCase(),
      className: className || "",
      children: [],
      value: "",
      selectionStart: 0,
      selectionEnd: 0,
      readOnly: false,
      title: "",
      _text: text === undefined ? "" : String(text),
      get textContent() {
        return this._text;
      },
      set textContent(next) {
        writes.push("text");
        this._text = next;
      },
      _hidden: false,
      get hidden() {
        return this._hidden;
      },
      set hidden(next) {
        writes.push("hidden");
        this._hidden = next;
      },
      getAttribute: (name) => (attributes.has(name) ? attributes.get(name) : null),
      setAttribute: (name, value) => {
        writes.push(name);
        attributes.set(name, String(value));
      },
      removeAttribute: (name) => {
        writes.push(name);
        attributes.delete(name);
      },
      appendChild(child) {
        this.children.push(child);
        return child;
      },
      addEventListener: (name, run) => {
        (listeners[name] = listeners[name] || []).push(run);
      },
      fire(name, event) {
        const full = Object.assign({ preventDefault: () => {} }, event);
        for (const run of listeners[name] || []) run(full);
        return full;
      },
      querySelector(selector) {
        const wanted = /^\[([a-z-]+)\]$/.exec(selector);
        const all = (n) => [n, ...n.children.flatMap(all)];
        const rest = all(this).slice(1);
        if (wanted) return rest.find((n) => n.getAttribute(wanted[1]) !== null) || null;
        return rest.find((n) => n.tagName === selector.toUpperCase()) || null;
      },
      getRootNode: () => root,
      focus() {
        root.activeElement = this;
        this.selectionStart = 0;
        this.selectionEnd = 0;
      }
    };
    return node;
  }

  const state = {
    draft: "",
    readOnly: false,
    nudges: 0,
    failures: [],
    sent: [],
    takes: true,
    refuseDraft: false,
    refuseClear: false,
    sendKey: "enter",
    held: false
  };
  const quota = () => {
    const err = new Error("full");
    err.failure = failure("STORAGE_QUOTA", "full");
    return err;
  };
  const port = {
    readDraft: () => state.draft,
    writeDraft: (words) => {
      if (state.refuseDraft) throw quota();
      state.draft = words;
    },
    clearDraft: () => {
      if (state.refuseClear) throw quota();
      state.draft = "";
    },
    onFailure: (why) => state.failures.push(why.code),
    sendKey: () => state.sendKey,
    isHeld: () => state.held,
    isReadOnly: () => state.readOnly,
    nudge: () => {
      state.nudges += 1;
    },
    send: (words) => {
      state.sent.push(words);
      return state.takes;
    }
  };

  function make(look = box.ADD_LOOK) {
    const made = box.createMessageBox(element, "it_1", look, port);
    const send = made.node.children[1].children[0];
    return { made, node: made.node, field: made.field, send };
  }
  function type(field, words) {
    field.value = words;
    field.fire("input", {});
  }
  return { element, root, writes, state, port, make, type };
}

const enter = { key: "Enter", keyCode: 13, isComposing: false, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false };

test("the add box is made with the draft in it, hidden, Send off only when blank", () => {
  const w = world();
  w.state.draft = "half a thought";
  const { node, field, send } = w.make();
  assert.equal(node.className, "lahe-rail-add");
  assert.equal(node.getAttribute("data-lahe-add"), "it_1");
  assert.equal(node.hidden, true);
  assert.equal(field.value, "half a thought");
  assert.equal(field.getAttribute("id"), null);
  assert.equal(field.id, "lahe-add-it_1");
  assert.equal(field.getAttribute("placeholder"), "Add another message");
  assert.equal(field.getAttribute("aria-label"), "Add another message to this comment");
  assert.equal(send.getAttribute("disabled"), null);
});

test("a key saves the draft in the same task and writes at most two attributes", () => {
  const w = world();
  const { field, send } = w.make();
  assert.equal(send.getAttribute("disabled"), "");
  w.writes.length = 0;
  w.type(field, "a");
  assert.equal(w.state.draft, "a");
  assert.equal(send.getAttribute("disabled"), null);
  assert.ok(w.writes.length <= 2, w.writes.join(","));
  w.writes.length = 0;
  w.type(field, "ab");
  assert.deepEqual(w.writes, []);
  w.type(field, "   ");
  assert.equal(send.getAttribute("disabled"), "");
});

test("a refused draft save says so, keeps the words, and Send sends what the field holds", () => {
  const w = world();
  const { field, send } = w.make();
  w.state.refuseDraft = true;
  w.type(field, "long words");
  assert.deepEqual(w.state.failures, ["STORAGE_QUOTA"]);
  assert.equal(field.value, "long words");
  assert.equal(send.getAttribute("disabled"), null);
  send.fire("click");
  assert.deepEqual(w.state.sent, ["long words"]);
  assert.equal(field.value, "");
});

test("any other error from a draft save is thrown", () => {
  const w = world();
  const { field } = w.make();
  w.port.writeDraft = () => {
    throw new Error("broken");
  };
  assert.throws(() => w.type(field, "a"), /broken/);
});

test("the send key and the button send; Shift-Enter and a composing Enter do not", () => {
  const w = world();
  const { field, send } = w.make();
  w.type(field, "first");
  field.fire("keydown", Object.assign({}, enter, { shiftKey: true }));
  field.fire("keydown", Object.assign({}, enter, { isComposing: true }));
  field.fire("keydown", Object.assign({}, enter, { keyCode: 229 }));
  assert.deepEqual(w.state.sent, []);
  const taken = [];
  field.fire("keydown", Object.assign({}, enter, { preventDefault: () => taken.push(1) }));
  assert.deepEqual(w.state.sent, ["first"]);
  assert.equal(taken.length, 1);
  w.type(field, "second");
  send.fire("click");
  assert.deepEqual(w.state.sent, ["first", "second"]);
});

test("with the Cmd-Enter setting a plain Enter is a new line", () => {
  const w = world();
  w.state.sendKey = "mod_enter";
  const { field } = w.make();
  w.type(field, "x");
  field.fire("keydown", enter);
  assert.deepEqual(w.state.sent, []);
  field.fire("keydown", Object.assign({}, enter, { metaKey: true }));
  assert.deepEqual(w.state.sent, ["x"]);
});

test("blank words are not sent", () => {
  const w = world();
  const { field, send } = w.make();
  w.type(field, "  \n ");
  send.fire("click");
  field.fire("keydown", enter);
  assert.deepEqual(w.state.sent, []);
});

test("a send that was taken empties the field and the draft; one that was not keeps both", () => {
  const w = world();
  const { field, send } = w.make();
  w.type(field, "keep me");
  w.state.takes = false;
  send.fire("click");
  assert.equal(field.value, "keep me");
  assert.equal(w.state.draft, "keep me");
  assert.equal(send.getAttribute("disabled"), null);
  w.state.takes = true;
  send.fire("click");
  assert.equal(field.value, "");
  assert.equal(w.state.draft, "");
  assert.equal(send.getAttribute("disabled"), "");
});

test("a refused clear of the draft is said and the field is still emptied", () => {
  const w = world();
  const { field, send } = w.make();
  w.type(field, "words");
  w.state.refuseClear = true;
  send.fire("click");
  assert.deepEqual(w.state.failures, ["STORAGE_QUOTA"]);
  assert.equal(field.value, "");
});

test("in a read-only window the box is locked, not disabled, and every press or typing key nudges", () => {
  const w = world();
  w.state.readOnly = true;
  const { node, field, send } = w.make();
  assert.equal(field.readOnly, true);
  assert.equal(field.getAttribute("data-lahe-locked"), "true");
  assert.equal(send.getAttribute("data-lahe-locked"), "true");
  assert.equal(field.getAttribute("disabled"), null);
  assert.equal(send.getAttribute("disabled"), null);
  node.fire("pointerdown");
  send.fire("click");
  field.fire("keydown", Object.assign({}, enter, { key: "a", keyCode: 65 }));
  field.fire("keydown", enter);
  assert.equal(w.state.nudges, 4);
  field.fire("keydown", Object.assign({}, enter, { key: "Tab", keyCode: 9 }));
  field.fire("keydown", Object.assign({}, enter, { key: "a", metaKey: true }));
  assert.equal(w.state.nudges, 4);
  w.type(field, "nothing");
  assert.equal(w.state.draft, "");
  assert.deepEqual(w.state.sent, []);
});

test("show fills the field from the draft only when it was hidden and nobody is in it", () => {
  const w = world();
  const { made, node, field } = w.make();
  w.state.draft = "newer";
  made.show(true);
  assert.equal(node.hidden, false);
  assert.equal(field.value, "newer");
  w.state.draft = "newest";
  made.show(true);
  assert.equal(field.value, "newer");
  made.show(false);
  w.root.activeElement = field;
  made.show(true);
  assert.equal(field.value, "newer");
});

test("a refresh never writes to the field", () => {
  const w = world();
  const { made, field } = w.make();
  made.show(true);
  field.value = "typed and not saved";
  made.show(true);
  made.paint();
  assert.equal(field.value, "typed and not saved");
});

test("take over moves the words, the caret and the selection, and saves them first", () => {
  const w = world();
  const from = w.make();
  w.type(from.field, "going on");
  from.field.selectionStart = 2;
  from.field.selectionEnd = 5;
  w.state.draft = "";
  const to = w.make(box.FOLLOW_UP_LOOK);
  to.made.takeOver(from.field);
  assert.equal(w.state.draft, "going on");
  assert.equal(to.field.value, "going on");
  assert.equal(w.root.activeElement, to.field);
  assert.deepEqual([to.field.selectionStart, to.field.selectionEnd], [2, 5]);
  assert.equal(to.send.getAttribute("disabled"), null);
});

test("the follow-up look is the Done tab's box", () => {
  const w = world();
  const { node, field, send } = w.make(box.FOLLOW_UP_LOOK);
  assert.equal(node.className, "lahe-followup");
  assert.equal(node.getAttribute("data-lahe-followup"), "it_1");
  assert.equal(field.className, "lahe-followup-input");
  assert.equal(field.id, "lahe-followup-it_1");
  assert.equal(field.getAttribute("rows"), "3");
  assert.equal(field.getAttribute("placeholder"), "Add a new message");
  assert.equal(field.getAttribute("aria-label"), "Follow up");
  assert.equal(send.className, "cardact");
});

test("typingIn answers the field of that box only when the caret is in it", () => {
  const w = world();
  const card = w.element("div");
  const { made } = w.make();
  card.appendChild(made.node);
  assert.equal(box.typingIn(card, "data-lahe-add"), null);
  w.root.activeElement = made.field;
  assert.equal(box.typingIn(card, "data-lahe-add"), made.field);
  assert.equal(box.typingIn(card, "data-lahe-followup"), null);
  assert.equal(box.typingIn(null, "data-lahe-add"), null);
});

test("with Hold on the Send button says where the words go", () => {
  const w = world();
  w.state.held = true;
  const { send } = w.make();
  assert.equal(send.textContent, "Send to queue");
});

test("a box that was off the page while Hold changed says what its button does when it is shown again", () => {
  const w = world();
  w.state.held = true;
  const { made, send } = w.make();
  w.state.held = false;
  made.show(true);
  assert.equal(send.textContent, "Send");
});
