// read-when: A zoom viewer unit test needs something more of a page than this fake gives.

"use strict";

// Just enough of a page, a window and a closed shadow root for the zoom
// viewer's modules to run in Node. No layout: every rectangle and computed
// style is what the test gave the element. It counts both, so a test can pin
// how often the viewer measured something.

function fakePage() {
  const counts = { styles: 0, rects: 0 };
  const timers = new Map();
  const frames = new Map();
  let nextId = 0;
  const doc = { activeElement: null };

  class Target {
    constructor() {
      this.listeners = new Map();
    }
    addEventListener(type, handler) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(handler);
    }
    removeEventListener(type, handler) {
      const list = this.listeners.get(type) || [];
      const at = list.indexOf(handler);
      if (at !== -1) list.splice(at, 1);
    }
    fire(type, fields) {
      const event = Object.assign(
        {
          type,
          target: this,
          defaultPrevented: false,
          stopped: false,
          preventDefault() {
            this.defaultPrevented = true;
          },
          stopPropagation() {
            this.stopped = true;
          }
        },
        fields
      );
      for (const handler of [...(this.listeners.get(type) || [])]) handler(event);
      return event;
    }
  }

  class Element extends Target {
    constructor(tag) {
      super();
      this.tagName = tag;
      this.nodeType = 1;
      this.ownerDocument = doc;
      this.attrs = new Map();
      this.children = [];
      this.parentElement = null;
      this.parentNode = null;
      this.root = null;
      this.style = {};
      this.computed = {};
      this.rect = { left: 0, top: 0, width: 0, height: 0 };
      this.text = "";
      this.hidden = false;
      this.id = "";
      this.className = "";
    }
    get attributes() {
      return [...this.attrs].map(([name, value]) => ({ name, value }));
    }
    getAttribute(name) {
      return this.attrs.has(name) ? this.attrs.get(name) : null;
    }
    hasAttribute(name) {
      return this.attrs.has(name);
    }
    setAttribute(name, value) {
      this.attrs.set(name, String(value));
    }
    removeAttribute(name) {
      this.attrs.delete(name);
    }
    appendChild(child) {
      child.remove();
      child.parentElement = this;
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    append(...children) {
      for (const child of children) this.appendChild(child);
    }
    remove() {
      const parent = this.parentNode;
      if (!parent) return;
      parent.children.splice(parent.children.indexOf(this), 1);
      this.parentNode = null;
      this.parentElement = null;
    }
    set textContent(value) {
      for (const child of [...this.children]) child.remove();
      this.text = String(value);
    }
    get textContent() {
      return this.text;
    }
    get isConnected() {
      let node = this;
      while (node.parentNode) node = node.parentNode;
      return node === doc.documentElement || !!(node.shadowHost && node.shadowHost.isConnected);
    }
    getRootNode() {
      let node = this;
      while (node.parentNode) node = node.parentNode;
      return node.shadowHost ? node : doc;
    }
    contains(other) {
      for (let node = other; node; node = node.parentNode) if (node === this) return true;
      return false;
    }
    descendants() {
      return this.children.flatMap((child) => [child, ...child.descendants()]);
    }
    querySelectorAll(selector) {
      if (selector === "*") return this.descendants();
      const tags = selector.split(",").map((part) => part.trim());
      return this.descendants().filter((node) => tags.includes(node.tagName));
    }
    querySelector(selector) {
      return this.descendants().find((node) => "#" + node.id === selector) || null;
    }
    closest(selector) {
      for (let node = this; node; node = node.parentElement) {
        if ("." + node.className === selector) return node;
      }
      return null;
    }
    cloneNode() {
      const copy = new Element(this.tagName);
      for (const [name, value] of this.attrs) copy.attrs.set(name, value);
      copy.viewBox = this.viewBox;
      for (const child of this.children) copy.appendChild(child.cloneNode(true));
      return copy;
    }
    getBoundingClientRect() {
      counts.rects += 1;
      const r = this.rect;
      return { left: r.left, top: r.top, width: r.width, height: r.height, right: r.left + r.width, bottom: r.top + r.height };
    }
    getClientRects() {
      return this.rect.width > 0 ? [this.rect] : [];
    }
    focus() {
      const root = this.getRootNode();
      if (root !== doc) {
        root.activeElement = this;
        doc.activeElement = root.shadowHost;
      } else doc.activeElement = this;
    }
    blur() {
      const root = this.getRootNode();
      if (root.activeElement === this) root.activeElement = null;
      this.fire("blur");
    }
    setPointerCapture() {}
    attachShadow() {
      const root = new Element("#shadow-root");
      root.shadowHost = this;
      root.activeElement = null;
      this.root = root;
      return root;
    }
  }

  const element = (tag, props) => Object.assign(new Element(tag), props);

  Object.assign(doc, new Target());
  for (const name of ["addEventListener", "removeEventListener", "fire"]) doc[name] = Target.prototype[name];
  doc.createElement = (tag) => new Element(tag);
  doc.documentElement = new Element("html");
  doc.body = doc.documentElement.appendChild(new Element("body"));
  doc.getElementById = (id) => doc.documentElement.descendants().find((node) => node.id === id) || null;
  doc.activeElement = doc.body;

  const win = new Target();
  Object.assign(win, {
    document: doc,
    innerWidth: 1280,
    innerHeight: 800,
    getComputedStyle(node) {
      counts.styles += 1;
      const style = Object.assign(
        { visibility: "visible", opacity: "1", backgroundColor: "rgba(0, 0, 0, 0)", color: "", fontFamily: "" },
        node.computed
      );
      style.getPropertyValue = (name) => style[name] || "";
      return style;
    },
    // The viewer's clock, run by hand with runTimers(): nothing here waits.
    setTimeout: (run) => {
      timers.set((nextId += 1), run);
      return nextId;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    requestAnimationFrame(run) {
      frames.set((nextId += 1), run);
      return nextId;
    },
    cancelAnimationFrame(id) {
      frames.delete(id);
    }
  });

  const flush = (queue) => () => {
    const due = [...queue.values()];
    queue.clear();
    for (const run of due) run();
  };

  /** An svg on the page, as a picture that earns a button unless told otherwise. */
  function drawing(rect, attributes) {
    const svg = element("svg", { rect, viewBox: { baseVal: { width: 0, height: 0 } } });
    for (const [name, value] of Object.entries(attributes || {})) svg.setAttribute(name, value);
    doc.body.appendChild(svg);
    return svg;
  }

  return { doc, win, counts, element, drawing, runTimers: flush(timers), runFrames: flush(frames), timers, frames };
}

module.exports = { fakePage };
