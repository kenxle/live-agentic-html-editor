/*
 * read-when: Comment or edit keys work when they should not, or are dead when they should work.
 */

import type { RefusalInfo } from "../rail/rail-types.ts";

export interface AccessFacts {
  readonly isPlaced: boolean;
  readonly isReadOnly: boolean;
  readonly isPresenting: boolean;
}
export interface Access {
  isReadOnly: () => boolean;
  mayWrite: () => boolean;
  arm: () => void;
  lost: (info: RefusalInfo) => void;
  held: () => void;
  present: (presenting: boolean) => void;
  placed: () => void;
}
export interface AccessParts {
  readonly isPresenting: () => boolean;
  readonly armGestures: () => void;
  readonly disarmGestures: () => void;
  readonly lockCards: () => void;
  readonly showRefusal: (info: RefusalInfo) => void;
  readonly hideRefusal: () => void;
  readonly heldAgain: () => void;
}

export function mayWrite(facts: AccessFacts): boolean {
  return facts.isPlaced && !facts.isReadOnly && !facts.isPresenting;
}

export function createAccess(parts: AccessParts): Access {
  let isPlaced = false;
  let isReadOnly = false;

  const mayNow = (): boolean => mayWrite({ isPlaced, isReadOnly, isPresenting: parts.isPresenting() });

  function arm(): void {
    if (mayNow()) parts.armGestures();
  }

  return {
    isReadOnly: () => isReadOnly,
    mayWrite: mayNow,
    arm,
    lost: (info) => {
      if (!isReadOnly) {
        isReadOnly = true;
        parts.disarmGestures();
        parts.lockCards();
      }
      parts.showRefusal(info);
    },
    held: () => {
      if (!isReadOnly) return;
      isReadOnly = false;
      arm();
      parts.lockCards();
      parts.hideRefusal();
      parts.heldAgain();
    },
    present: (presenting) => {
      if (presenting) parts.disarmGestures();
      else arm();
    },
    placed: () => {
      isPlaced = true;
      arm();
    }
  };
}
