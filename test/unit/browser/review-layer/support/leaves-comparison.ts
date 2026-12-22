/*
 * read-when: Comparing the short leaf walk with the whole one.
 */

import { leafWalk, leavesAfter } from "../../../../../src/browser/review-layer/anchoring/blocks.ts";
import type { InsertPoint } from "../../../../../src/browser/review-layer/anchoring/blocks.ts";
import type { FakeNode } from "./fake-page.ts";
import { randomPage, seeded } from "./random-page.ts";

export interface LeavesComparison {
  readonly compared: number;
  readonly found: number;
  readonly different: readonly string[];
}

const LIMITS = [1, 2, 3, 5, 12] as const;

function everyNode(node: FakeNode): FakeNode[] {
  return [node, ...node.childNodes.flatMap(everyNode)];
}

export function compareLeaves(
  seed: number,
  points: number,
  startAt: (point: InsertPoint<FakeNode>) => InsertPoint<FakeNode> = (point) => point
): LeavesComparison {
  const doc = randomPage(seed, 80, seed % 3 === 0 ? 14 : 6);
  const random = seeded(seed * 104729);
  const parents = everyNode(doc.body).filter((node) => node.nodeType === 1);
  const different: string[] = [];
  let found = 0;
  for (let i = 0; i < points; i += 1) {
    const parent = parents[Math.floor(random() * parents.length)] ?? doc.body;
    const before = parent.childNodes[Math.floor(random() * (parent.childNodes.length + 1))] ?? null;
    const limit = LIMITS[Math.floor(random() * LIMITS.length)] ?? 1;
    const whole = leafWalk(doc.body, { parent, before }).slice(0, limit);
    const near = leavesAfter(doc.body, startAt({ parent, before }), limit);
    if (whole.length > 0) found += 1;
    if (near.length !== whole.length || near.some((leaf, at) => leaf !== whole[at])) {
      different.push("seed " + String(seed) + " point " + String(i) + " limit " + String(limit));
    }
  }
  return { compared: points, found, different };
}
