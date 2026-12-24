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
  arm: () => void;
  lost: (info: RefusalInfo) => void;
  held: () => void;
  present: (presenting: boolean) => void;
  placed: () => void;
}
export interface AccessParts {
  readonly isPresenting: () => boolean;
  readonly armComments: () => void;
  readonly armEdits: () => void;
  readonly disarmGestures: () => void;
  readonly lockCards: () => void;
  readonly showRefusal: (info: RefusalInfo) => void;
  readonly hideRefusal: () => void;
  readonly heldAgain: () => void;
}

export function mayComment(facts: AccessFacts): boolean {
  return !facts.isReadOnly && !facts.isPresenting;
}

export function mayEdit(facts: AccessFacts): boolean {
  return facts.isPlaced && mayComment(facts);
}

export function createAccess(parts: AccessParts): Access {
  let isPlaced = false;
  let isReadOnly = false;

  const now = (): AccessFacts => ({ isPlaced, isReadOnly, isPresenting: parts.isPresenting() });

  function arm(): void {
    if (mayComment(now())) parts.armComments();
    if (mayEdit(now())) parts.armEdits();
  }

  return {
    isReadOnly: () => isReadOnly,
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
      if (mayEdit(now())) parts.armEdits();
    }
  };
}
