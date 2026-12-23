/*
 * read-when: The move between the rail and the pill is slow or leaves something behind.
 */

const MORPH_MS = 300;
const GHOST = "data-lahe-ghost";
const LISTED = "[data-card-id], .lahe-rail-othercard";

function shallow(node: HTMLElement): HTMLElement {
  const copy = node.cloneNode(false);
  if (!isElement(copy)) throw new TypeError("a copy of an element is an element");
  return copy;
}

function isElement(node: Node): node is HTMLElement {
  return node.nodeType === 1;
}

function paneShell(pane: HTMLElement): HTMLElement {
  const copy = shallow(pane);
  let room = pane.clientHeight;
  for (const child of pane.children) {
    if (!child.matches(LISTED)) {
      copy.appendChild(child.cloneNode(true));
      continue;
    }
    if (room <= 0 || !isElement(child)) continue;
    const height = child.offsetHeight;
    if (height === 0) continue;
    room -= height;
    copy.appendChild(child.cloneNode(true));
  }
  return copy;
}

export function shellOf(rail: HTMLElement): HTMLElement {
  const copy = shallow(rail);
  for (const part of rail.children) {
    if (!part.classList.contains("panes") || !isElement(part)) {
      copy.appendChild(part.cloneNode(true));
      continue;
    }
    const panes = shallow(part);
    for (const pane of part.children) {
      if (isElement(pane)) panes.appendChild(paneShell(pane));
    }
    copy.appendChild(panes);
  }
  return copy;
}

function toward(from: DOMRect, to: DOMRect): string {
  return (
    "translate(" + String(to.left - from.left) + "px," + String(to.top - from.top) + "px) " +
    "scale(" + String(to.width / Math.max(1, from.width)) + "," + String(to.height / Math.max(1, from.height)) + ")"
  );
}

function place(rail: HTMLElement, ghost: HTMLElement): void {
  ghost.hidden = false;
  ghost.removeAttribute("id");
  for (const node of ghost.querySelectorAll("[id],[role]")) {
    node.removeAttribute("id");
    node.removeAttribute("role");
  }
  ghost.setAttribute("aria-hidden", "true");
  ghost.setAttribute(GHOST, "");
  ghost.inert = true;
  ghost.style.pointerEvents = "none";
  rail.after(ghost);
}

function dropWhenDone(ghost: HTMLElement, moving: Animation): void {
  const drop = (): void => {
    ghost.remove();
  };
  moving.onfinish = drop;
  moving.oncancel = drop;
}

export function morph(rail: HTMLElement, pill: HTMLElement, change: () => void): boolean {
  const view = rail.ownerDocument.defaultView;
  const still = !view || !("animate" in rail) || view.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const closing = !rail.hidden;
  const before = still ? null : (closing ? rail : pill).getBoundingClientRect();
  const old = !still && closing ? shellOf(rail) : null;
  while (rail.nextElementSibling?.hasAttribute(GHOST)) rail.nextElementSibling.remove();
  change();
  if (!before || rail.hidden !== closing) return false;
  if (closing) {
    const landed = pill.getBoundingClientRect();
    if (!old || !landed.width) return false;
    place(rail, old);
    dropWhenDone(
      old,
      old.animate(
        [
          { transformOrigin: "0 0", transform: "none", opacity: 1 },
          { transformOrigin: "0 0", transform: toward(before, landed), opacity: 0 }
        ],
        { duration: MORPH_MS, easing: "cubic-bezier(.4,0,.2,1)" }
      )
    );
    pill.animate([{ opacity: 0 }, { opacity: 0, offset: 0.6 }, { opacity: 1 }], { duration: MORPH_MS });
    return true;
  }
  const grown = rail.getBoundingClientRect();
  if (!grown.width) return false;
  const ghost = shellOf(rail);
  place(rail, ghost);
  dropWhenDone(
    ghost,
    ghost.animate(
      [
        { transformOrigin: "0 0", transform: toward(grown, before), opacity: 0.3 },
        { transformOrigin: "0 0", transform: "none", opacity: 1 }
      ],
      { duration: MORPH_MS, easing: "cubic-bezier(.2,.8,.2,1)" }
    )
  );
  rail.animate([{ opacity: 0 }, { opacity: 0, offset: 0.9 }, { opacity: 1 }], { duration: MORPH_MS });
  return true;
}
