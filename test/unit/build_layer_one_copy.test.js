// read-when: A second script tag breaks a reviewed page, or a module of the layer does something as it loads.
// not-for: The rule itself; see test/unit/browser/review-layer/boot/one-copy.test.ts.

"use strict";

// The real file, run twice in one page.
//
// The guard against a second copy is a line of main.ts, the last module of the
// file. By then every other module has been evaluated. So the guard holds only
// while a module that is merely loaded changes nothing outside itself: this test
// writes down whatever the file does to the page as it runs.

const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");

const build = require("../../scripts/build-layer.js");

let layer;
let library;

test.before(async () => {
  const outputs = await build.buildAll();
  layer = outputs[0].contents;
  library = outputs[1].contents;
});

test.after(() => build.stop());

/**
 * A page that writes down what a script does to it: each thing it reads off the
 * document, each name of Lahe's it reads off the window, and everything it
 * writes, adds, takes away or calls. What a browser can do (is there a
 * localStorage, a highlight registry) may be looked up without a word.
 */
function page(readyState) {
  const did = [];
  const heard = [];
  const state = { readyState };
  const watched = (name, known) =>
    new Proxy(known, {
      get(from, key) {
        if (typeof key === "symbol") return from[key];
        did.push(name + "." + key);
        return from[key];
      },
      set(from, key, value) {
        did.push("set " + name + "." + String(key));
        from[key] = value;
        return true;
      },
      deleteProperty(from, key) {
        did.push("delete " + name + "." + String(key));
        return delete from[key];
      }
    });
  const document = watched("document", {
    get readyState() {
      return state.readyState;
    },
    currentScript: null,
    querySelector: () => null,
    addEventListener: (type, run) => heard.push({ type, run })
  });
  const noted = (name) => () => {
    did.push("called " + name);
    return 0;
  };
  const storage = (name) => ({
    getItem: noted(name + ".getItem"),
    setItem: noted(name + ".setItem"),
    removeItem: noted(name + ".removeItem"),
    key: noted(name + ".key")
  });
  const known = {
    document,
    history: watched("history", { pushState() {}, replaceState() {} }),
    localStorage: storage("localStorage"),
    sessionStorage: storage("sessionStorage"),
    navigator: { platform: "MacIntel" },
    CSS: { highlights: watched("highlights", new Map()) },
    Highlight: class {},
    crypto: globalThis.crypto
  };
  for (const name of ["addEventListener", "setTimeout", "setInterval", "queueMicrotask", "requestAnimationFrame", "fetch"]) {
    known[name] = noted(name);
  }
  known.window = known;
  // The names of Lahe on the window, each read and each write written down.
  const lahes = {};
  for (const name of ["LAHE", "__lahe", "__laheStarting"]) {
    Object.defineProperty(known, name, {
      configurable: true,
      get: () => {
        did.push("window." + name);
        return lahes[name];
      },
      set: (value) => {
        did.push("set window." + name);
        lahes[name] = value;
      }
    });
  }
  const names = Object.getOwnPropertyNames(known);
  vm.createContext(known);
  const script = new vm.Script(layer);
  return {
    window: lahes,
    run() {
      did.length = 0;
      script.runInContext(known);
      const added = Object.getOwnPropertyNames(known).filter((name) => !names.includes(name));
      return [...new Set(did), ...added.map((name) => "added window." + name)];
    },
    parsed() {
      state.readyState = "interactive";
      for (const { run } of heard.splice(0)) run();
    }
  };
}

test("a first copy publishes itself and waits for the page; it touches nothing else", () => {
  const one = page("loading");
  assert.deepEqual(one.run(), [
    "window.__lahe",
    "window.__laheStarting",
    "document.currentScript",
    "window.LAHE",
    "set window.LAHE",
    "document.readyState",
    "set window.__laheStarting",
    "document.addEventListener"
  ]);
  assert.equal(typeof one.window.LAHE.layer.boot, "function");
});

test("while a first copy waits for the page, a second one reads two names and does nothing", () => {
  const one = page("loading");
  one.run();
  const { LAHE } = one.window;
  const { layer: first } = LAHE;
  assert.deepEqual(one.run(), ["window.__lahe", "window.__laheStarting"]);
  assert.equal(one.window.LAHE, LAHE);
  assert.equal(LAHE.layer, first);
});

test("once a copy has booted, a second one reads one name and does nothing", () => {
  const one = page("complete");
  one.run();
  const { layer: first } = one.window.LAHE;
  one.window.__lahe = { booted: true };
  assert.deepEqual(one.run(), ["window.__lahe"]);
  assert.equal(one.window.LAHE.layer, first);
});

test("a page with no script tag for it gets no start, and a later copy takes the turn", () => {
  const one = page("loading");
  one.run();
  const { layer: first } = one.window.LAHE;
  one.parsed();
  assert.equal(one.window.__lahe, undefined);
  one.run();
  assert.notEqual(one.window.LAHE.layer, first);
});

test("a name the page put on window.LAHE stays", () => {
  const one = page("complete");
  one.window.LAHE = { mine: "kept" };
  one.run();
  assert.deepEqual(Object.keys(one.window.LAHE), ["mine", "version", "layer"]);
  assert.equal(one.window.LAHE.mine, "kept");
});

test("the Library page's file has no guard", () => {
  assert.equal(library.includes("__laheStarting"), false);
});
