/*
 * read-when: With Hold on, a card says Ready while its event is waiting to be released.
 */

export function mayBeHeld(held: boolean, card: HTMLElement | null): boolean {
  return held && card?.getAttribute("data-state") === "ready";
}
