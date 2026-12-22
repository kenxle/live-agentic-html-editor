// read-when: Changing how the Send buttons are relabeled for Hold (paintSendButton in src/layer/highlight.js), or when these tests fail.
// not-for: What Hold does to the queue; see test/unit/hold_toggle.test.js.

// The rail repaints every Send button each time a card changes, so a repaint
// that finds a button already right must not touch it. Each write is a DOM
// mutation the browser restyles, and on a review with seventy cards the
// rewrites alone made every keystroke in an edit lag.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const highlight = require("../../src/layer/highlight.js");

// A button with just enough of an element to be painted, counting writes.
function fakeButton() {
  const attrs = Object.create(null);
  const button = {
    writes: 0,
    _text: "",
    _title: "",
    getAttribute(name) {
      return name in attrs ? attrs[name] : null;
    },
    setAttribute(name, value) {
      button.writes += 1;
      attrs[name] = String(value);
    },
    removeAttribute(name) {
      if (name in attrs) button.writes += 1;
      delete attrs[name];
    },
    get textContent() {
      return button._text;
    },
    set textContent(value) {
      button.writes += 1;
      button._text = String(value);
    },
    get title() {
      return button._title;
    },
    set title(value) {
      button.writes += 1;
      button._title = String(value);
    }
  };
  return button;
}

function rootWith(buttons) {
  return {
    querySelectorAll() {
      return buttons;
    }
  };
}

test("a second paint in the same Hold state writes nothing", () => {
  const button = fakeButton();
  highlight.paintSendButton(button, false, "Send");
  const label = button.textContent;
  button.writes = 0;

  highlight.paintSendButtons(rootWith([button]), false);
  assert.equal(button.writes, 0, "an unchanged button is left alone");
  assert.equal(button.textContent, label);
});

test("turning Hold on and off still relabels the button", () => {
  const button = fakeButton();
  highlight.paintSendButton(button, false, "Send");
  const label = button.textContent;

  highlight.paintSendButtons(rootWith([button]), true);
  assert.notEqual(button.textContent, label, "held reads differently");
  assert.equal(button.getAttribute("data-lahe-held"), "true");

  button.writes = 0;
  highlight.paintSendButtons(rootWith([button]), true);
  assert.equal(button.writes, 0, "held twice writes once");

  highlight.paintSendButtons(rootWith([button]), false);
  assert.equal(button.textContent, label, "released reads as Send again");
  assert.equal(button.getAttribute("data-lahe-held"), null);
});

test("a new label on an already painted button is applied", () => {
  const button = fakeButton();
  highlight.paintSendButton(button, false, "Send");
  highlight.paintSendButton(button, false, "Reply");
  assert.equal(button.textContent, "Reply");
});
