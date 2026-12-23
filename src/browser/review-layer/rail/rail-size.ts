/*
 * read-when: The rail has the wrong width, or something on the page does not keep clear of it.
 */

import { RAIL_ALLOWANCE_PROP } from "../protection/surface-names.ts";
import { setHidden } from "./elements.ts";
import type { RailParts } from "./rail-frame.ts";
import type { WidthPort } from "./rail-grip.ts";
import type { RailMemory } from "./rail-memory.ts";
import { RAIL_EDGE_GAP, RAIL_MIN_WIDTH, clampRailWidth, defaultRailWidth } from "./rail-width.ts";

export interface RailSize extends WidthPort {
  apply(): number | null;
  show(collapsed: boolean): void;
  allowance(): number;
}

export function createRailSize(memory: RailMemory, parts: () => RailParts | null, surfaceHost: () => HTMLElement | null, settled: () => void): RailSize {
  let chosen = memory.read().width;

  function viewport(): number | null {
    const drawn = parts();
    return drawn ? (drawn.rail.ownerDocument.defaultView?.innerWidth ?? null) : null;
  }

  function current(): number {
    const drawn = parts();
    if (drawn && !drawn.rail.hidden) {
      const { width } = drawn.rail.getBoundingClientRect();
      if (width > 0) return width;
    }
    const view = viewport();
    return clampRailWidth(chosen, view) ?? defaultRailWidth(view);
  }

  function allowance(): number {
    return Math.round(current() + RAIL_EDGE_GAP);
  }

  function publish(drawn: RailParts): void {
    const room = allowance();
    const style = surfaceHost()?.style;
    const said = String(room) + "px";
    if (style && style.getPropertyValue(RAIL_ALLOWANCE_PROP) !== said) style.setProperty(RAIL_ALLOWANCE_PROP, said);
    drawn.toasts.place(drawn.rail.hidden ? null : room);
  }

  function apply(): number | null {
    const drawn = parts();
    if (!drawn) return null;
    const view = viewport();
    const want = clampRailWidth(chosen, view);
    drawn.rail.style.width = want === null ? "" : String(want) + "px";
    publish(drawn);
    const width = Math.round(current());
    drawn.grip.draw(width, clampRailWidth(view ?? RAIL_MIN_WIDTH, view) ?? width);
    return want;
  }

  return {
    current,
    viewport,
    allowance,
    apply,
    chosen: () => chosen,
    set: (width, keep) => {
      chosen = width;
      apply();
      if (!keep) return;
      memory.change({ width });
      settled();
    },
    show: (collapsed) => {
      const drawn = parts();
      if (!drawn) return;
      setHidden(drawn.rail, collapsed);
      setHidden(drawn.pill.node, !collapsed);
      publish(drawn);
    }
  };
}
