/*
 * read-when: A Node test needs the few parts of a page that the rail's cards use, with every write and search counted.
 */

"use strict";

// Not a DOM. It holds a tree, attributes, classes, inline styles, events that
// bubble and a closed root's activeElement, because those are what a card is
// made of. What a card looks like is a browser spec's question.

function fakePage() {
  const counts = { writes: 0, searches: 0, reads: 0 };
  const page = { counts, active: null, frames: [], timers: [], listeners: 0 };

  function matches(node, selector) {
    return selector.split(",").some((one) => {
      const [, tag, className, attribute, value] = /^([a-z]*)((?:\.[\w-]+)*)(?:\[([\w-]+)(?:='([^']*)')?\])?$/.exec(one.trim()) || [];
      if (tag === undefined) throw new Error("fake page: selector not known: " + selector);
      if (tag && node.tagName !== tag.toUpperCase()) return false;
      if (className && !className.slice(1).split(".").every((name) => node.classList.contains(name))) return false;
      if (!attribute) return true;
      return value === undefined ? node.attributes.has(attribute) : node.attributes.get(attribute) === value;
    });
  }

  class FakeNode {
    constructor(tag) {
      this.nodeType = 1;
      this.tagName = tag.toUpperCase();
      this.attributes = new Map();
      this.childNodes = [];
      this.parentNode = null;
      this.words = "";
      this.handlers = {};
      this.scrollHeight = 0;
      this.clientHeight = 0;
      this.isContentEditable = false;
      this.ownerDocument = document;
      const inline = {};
      this.style = new Proxy(inline, {
        get: (from, name) => from[name] || "",
        set: (to, name, value) => {
          counts.writes += 1;
          to[name] = value;
          return true;
        }
      });
      const node = this;
      this.classList = {
        contains: (name) => node.className.split(" ").includes(name),
        add: (name) => {
          if (!this.classList.contains(name)) node.className = (node.className + " " + name).trim();
        },
        toggle: (name, on) => (on ? this.classList.add(name) : this.classList.remove(name)),
        remove: (name) => {
          if (this.classList.contains(name)) node.className = node.className.split(" ").filter((each) => each !== name).join(" ");
        }
      };
    }
    get children() {
      return this.childNodes;
    }
    get firstChild() {
      return this.childNodes[0] || null;
    }
    get nextSibling() {
      const row = this.parentNode ? this.parentNode.childNodes : [];
      return row[row.indexOf(this) + 1] || null;
    }
    get isConnected() {
      let node = this;
      while (node.parentNode) node = node.parentNode;
      return node === root;
    }
    get className() {
      return this.attributes.get("class") || "";
    }
    set className(value) {
      this.setAttribute("class", value);
    }
    get title() {
      return this.attributes.get("title") || "";
    }
    set title(value) {
      this.setAttribute("title", value);
    }
    get id() {
      return this.attributes.get("id") || "";
    }
    set id(value) {
      this.setAttribute("id", value);
    }
    get hidden() {
      return this.attributes.has("hidden");
    }
    set hidden(value) {
      if (value) this.setAttribute("hidden", "");
      else this.removeAttribute("hidden");
    }
    get textContent() {
      return this.words + this.childNodes.map((child) => child.textContent).join("");
    }
    set textContent(value) {
      counts.writes += 1;
      for (const child of this.childNodes) child.parentNode = null;
      this.childNodes = [];
      this.words = value === null || value === undefined ? "" : String(value);
    }
    set innerHTML(value) {
      counts.writes += 1;
      this.markup = value;
    }
    getAttribute(name) {
      counts.reads += 1;
      return this.attributes.has(name) ? this.attributes.get(name) : null;
    }
    hasAttribute(name) {
      return this.attributes.has(name);
    }
    setAttribute(name, value) {
      counts.writes += 1;
      this.attributes.set(name, String(value));
    }
    removeAttribute(name) {
      counts.writes += 1;
      this.attributes.delete(name);
    }
    insertBefore(node, before) {
      counts.writes += 1;
      if (node.contains(page.active)) page.active = null;
      if (node.parentNode) node.parentNode.childNodes.splice(node.parentNode.childNodes.indexOf(node), 1);
      const at = before ? this.childNodes.indexOf(before) : this.childNodes.length;
      if (at === -1) throw new Error("fake page: insertBefore names a node that is not a child");
      this.childNodes.splice(at, 0, node);
      node.parentNode = this;
      return node;
    }
    appendChild(node) {
      return this.insertBefore(node, null);
    }
    append(...nodes) {
      for (const node of nodes) this.insertBefore(node, null);
    }
    remove() {
      if (!this.parentNode) return;
      counts.writes += 1;
      if (this.contains(page.active)) page.active = null;
      this.parentNode.childNodes.splice(this.parentNode.childNodes.indexOf(this), 1);
      this.parentNode = null;
    }
    removeChild(node) {
      node.remove();
      return node;
    }
    replaceChildren(...nodes) {
      this.textContent = "";
      this.append(...nodes);
    }
    contains(node) {
      for (let at = node; at; at = at.parentNode) if (at === this) return true;
      return false;
    }
    closest(selector) {
      for (let at = this; at && at.nodeType === 1; at = at.parentNode) if (matches(at, selector)) return at;
      return null;
    }
    matches(selector) {
      return matches(this, selector);
    }
    querySelectorAll(selector) {
      counts.searches += 1;
      const found = [];
      const walk = (node) => {
        for (const child of node.childNodes) {
          if (matches(child, selector)) found.push(child);
          walk(child);
        }
      };
      walk(this);
      return found;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
    getRootNode() {
      let node = this;
      while (node.parentNode) node = node.parentNode;
      return node;
    }
    addEventListener(type, handler) {
      page.listeners += 1;
      (this.handlers[type] ||= []).push(handler);
    }
    removeEventListener(type, handler) {
      page.listeners -= 1;
      this.handlers[type] = (this.handlers[type] || []).filter((each) => each !== handler);
    }
    focus() {
      page.active = this;
    }
    blur() {
      page.active = null;
    }
    getBoundingClientRect() {
      return { x: 0, y: 0, width: 0, height: 0 };
    }
  }

  const document = {
    createElement: (tag) => new FakeNode(tag),
    handlers: {},
    addEventListener: FakeNode.prototype.addEventListener,
    removeEventListener: FakeNode.prototype.removeEventListener,
    getElementsByClassName: () => [],
    defaultView: {
      requestAnimationFrame: (run) => page.frames.push(run),
      setTimeout: (run) => page.timers.push(run)
    }
  };
  const root = new FakeNode("root");
  root.nodeType = 11;
  root.host = {};

  Object.defineProperty(root, "activeElement", { get: () => page.active });

  /** Send an event up the tree, the way a click bubbles. Answers the event. */
  page.send = (node, type, extra) => {
    const event = {
      type,
      target: node,
      button: 0,
      clientX: 0,
      clientY: 0,
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
      stopPropagation() {
        this.stopped = true;
      },
      composedPath: () => {
        const path = [];
        for (let at = node; at; at = at.parentNode) path.push(at);
        return path;
      },
      ...extra
    };
    for (let at = node; at && !event.stopped; at = at.parentNode) (at.handlers[type] || []).slice().forEach((run) => run(event));
    if (!event.stopped) (document.handlers[type] || []).slice().forEach((run) => run(event));
    return event;
  };
  page.press = (node, extra) => {
    page.send(node, "mousedown", extra);
    return page.send(node, "click", extra);
  };
  /** Run the frames that were asked for. */
  page.frame = () => {
    page.frames.splice(0).forEach((run) => run());
  };
  /** Run the timers that were set, whatever their length. */
  page.tick = () => {
    page.timers.splice(0).forEach((run) => run());
  };
  /** The counts since the last call. */
  page.since = () => {
    const now = { ...counts };
    counts.writes = 0;
    counts.searches = 0;
    counts.reads = 0;
    return now;
  };
  page.element = (tag, className, text) => {
    const node = new FakeNode(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  return Object.assign(page, { document, root });
}

module.exports = { fakePage };
