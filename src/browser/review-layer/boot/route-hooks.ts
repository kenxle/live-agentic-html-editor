/*
 * read-when: A client-side move is not noticed.
 */

export interface RouteHistory {
  pushState: History["pushState"];
  replaceState: History["replaceState"];
}
export type RouteCall = "pushState" | "replaceState";

function hook(history: RouteHistory, call: RouteCall, told: () => void): () => void {
  const original = history[call];
  let isOn = true;
  const ours: History["pushState"] = (data, unused, url) => {
    original.call(history, data, unused, url);
    if (isOn) told();
  };
  history[call] = ours;
  return () => {
    isOn = false;
    if (history[call] === ours) history[call] = original;
  };
}

export function hookRoutes(history: RouteHistory, onRoute: (call: RouteCall) => void): () => void {
  const calls: readonly RouteCall[] = ["pushState", "replaceState"];
  const unhooks = calls.map((call) => hook(history, call, () => { onRoute(call); }));
  return () => {
    for (const unhook of unhooks) unhook();
  };
}
