/*
 * read-when: Adding anything drawn over the page, or Lahe's host is missing or doubled.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { createSurface } from "../../../../../src/browser/review-layer/protection/surface.ts";
import { SURFACE_ID } from "../../../../../src/browser/review-layer/protection/surface-names.ts";

class FakeHost {
  id = "";
  isConnected = false;
  textContent = "";
  readonly children: unknown[] = [];

  setAttribute(): void {
    return;
  }

  removeAttribute(): void {
    return;
  }

  append(child: unknown): void {
    this.children.push(child);
  }

  attachShadow(): FakeHost {
    return new FakeHost();
  }

  addEventListener(): void {
    return;
  }

  remove(): void {
    this.isConnected = false;
  }
}

function isDocument(value: object): value is Document {
  return "createElement" in value;
}

function isFake(value: unknown): value is FakeHost {
  return value instanceof FakeHost;
}

function page() {
  const inBody: FakeHost[] = [];
  const doc = {
    createElement: () => new FakeHost(),
    documentElement: new FakeHost(),
    querySelector: () => ({
      append: (host: FakeHost) => {
        host.isConnected = true;
        inBody.push(host);
      }
    }),
    getElementById: (id: string) => (id === SURFACE_ID ? new FakeHost() : null)
  };
  if (!isDocument(doc)) throw new Error("not a document");
  return { inBody, layer: createSurface(doc, null) };
}

test("whoever asks gets the one host, on the page or off it", () => {
  const { inBody, layer } = page();
  const { host, root } = layer.surface();
  assert.ok(isFake(host));
  host.isConnected = false;
  assert.equal(layer.surface().host, host);
  assert.equal(layer.surface().root, root);
  layer.addSurfaceStyle("boxes", "p {}");
  assert.equal(inBody.length, 1, "nobody but the keeper puts it back");
});

test("an element of the page with Lahe's id is not Lahe's, and does not stop it", () => {
  const { layer } = page();
  const { host } = layer.surface();
  assert.ok(isFake(host));
  assert.equal(host.id, SURFACE_ID);
});

test("after it is removed, the next one who asks gets a new one", () => {
  const { inBody, layer } = page();
  const { host } = layer.surface();
  layer.remove();
  assert.notEqual(layer.surface().host, host);
  assert.equal(inBody.length, 2);
});
