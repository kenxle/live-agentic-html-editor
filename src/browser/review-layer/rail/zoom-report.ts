/*
 * read-when: A browser spec needs to know something about the zoom viewer.
 */

import type { ZoomControl } from "./zoom-view.ts";

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
export interface ZoomReport {
  readonly button: {
    readonly shown: boolean;
    readonly focused: boolean;
    readonly hidePending: boolean;
    readonly opacity: number;
    readonly movesSeen: number;
    readonly rect: Box | null;
    readonly targetId: string | null;
    readonly targetTag: string | null;
  };
  readonly viewer:
    | { readonly open: false }
    | {
        readonly open: true;
        readonly kind: "img" | "svg";
        readonly scale: number;
        readonly x: number;
        readonly y: number;
        readonly width: number;
        readonly height: number;
        readonly label: string;
        readonly scheme: string | null;
        readonly contentRect: Box;
        readonly markup: string | null;
        readonly src: string | null;
        readonly controls: Readonly<Record<ZoomControl, Box>>;
      };
}

export function boxOf(node: Element): Box {
  const rect = node.getBoundingClientRect();
  return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
}
