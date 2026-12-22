/*
 * read-when: Adding a page framework that changes elements in place.
 */

import { TURBO_PERMANENT_ATTR } from "../../../contract/markers.ts";

export interface MorphFramework {
  readonly name: string;
  readonly skipAttribute: string;
  readonly beforeMorphEvent: string;
  readonly morphEvent: string;
}

export const FRAMEWORKS: readonly MorphFramework[] = [
  {
    name: "turbo",
    skipAttribute: TURBO_PERMANENT_ATTR,
    beforeMorphEvent: "turbo:before-morph-element",
    morphEvent: "turbo:morph"
  },
  {
    name: "harness_repaint_engine",
    skipAttribute: "data-lahe-permanent",
    beforeMorphEvent: "lahe:before-morph-element",
    morphEvent: "lahe:repainted"
  },
  {
    name: "app_fixture_morph_engine",
    skipAttribute: "data-app-permanent",
    beforeMorphEvent: "app:before-morph-element",
    morphEvent: "app:morph"
  }
];

export const SKIP_ATTRIBUTES: readonly string[] = FRAMEWORKS.map((framework) => framework.skipAttribute);
export const BEFORE_MORPH_EVENTS: readonly string[] = FRAMEWORKS.map((framework) => framework.beforeMorphEvent);
export const MORPH_EVENTS: readonly string[] = FRAMEWORKS.map((framework) => framework.morphEvent);
