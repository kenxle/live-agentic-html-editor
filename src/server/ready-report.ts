/*
 * read-when: Changing what service.json says about the pages port, the printed addresses or the login item.
 */

import type { JsonObject } from "../contract/json-object.ts";
import { PAGES } from "../contract/site-addresses.ts";
import type { Addresses, OptionReport } from "./sites/addresses.ts";
import type { ReadyDetails } from "./store/ready-file.ts";
import type { Bound } from "./system/listeners.ts";

const REVIEWS_NAMED = 20;

export interface PagesReport {
  readonly mode: string;
  readonly port: number;
  readonly printed_ending: string;
  readonly printed_ending_reason: string;
  readonly port_free: OptionReport;
  readonly lahe_names: OptionReport;
  readonly lahe_proved_on?: number;
  readonly printed_port: number;
}

export interface Serving {
  readonly bound: Bound;
  readonly addresses: Pick<Addresses, "report" | "printedPort" | "laheProvedOn">;
  readonly startedAt: string;
  readonly alwaysOn: boolean;
  readonly installed: JsonObject | null;
}

export function pagesReport(bound: Bound, addresses: Serving["addresses"]): PagesReport {
  const { port_free: portFree, lahe_names: laheNames } = addresses.report();
  const provedOn = addresses.laheProvedOn();
  return {
    mode: PAGES.MODE_SITES,
    port: bound.pagesPort,
    printed_ending: PAGES.PRINTED_ENDING,
    printed_ending_reason: PAGES.PRINTED_ENDING_REASON,
    port_free: portFree,
    lahe_names: laheNames,
    ...(provedOn !== null && { lahe_proved_on: provedOn }),
    printed_port: addresses.printedPort()
  };
}

export function readyDetails(serving: Serving): ReadyDetails {
  const { installed } = serving;
  return {
    port: serving.bound.port,
    started_at: serving.startedAt,
    pages: pagesReport(serving.bound, serving.addresses),
    always_on: serving.alwaysOn,
    install:
      installed !== null && serving.alwaysOn
        ? { system: installed["system"], label: installed["label"], login_item: installed["login_item"] || null }
        : null
  };
}

function reviewsHeld(ids: readonly string[]): string {
  if (ids.length > REVIEWS_NAMED) return String(ids.length) + " held";
  return ids.join(", ") || "none";
}

function whoRunsIt({ installed, alwaysOn }: Serving): string {
  if (!alwaysOn) return "no login item: started on demand, and stops itself when nothing needs it";
  if (installed === null) return "always on, with no install.json for this port";
  return "login item " + String(installed["label"]) + " (" + String(installed["system"]) + ") runs this helper; it does not stop when quiet";
}

export function startLines(
  serving: Serving,
  where: { readonly dir: string; readonly url: string; readonly reviews: readonly string[] }
): readonly string[] {
  const pages = pagesReport(serving.bound, serving.addresses);
  const port = String(pages.port);
  const printed = pages.port_free.verified
    ? "printed without the port"
    : "printed with :" + port + " (port-80 forward: " + String(pages.port_free.reason) + ")";
  return [
    "serving on " + where.url + ", state directory " + where.dir + ", reviews " + reviewsHeld(where.reviews),
    "pages on port " + port + "; addresses print as <name>." + pages.printed_ending + " because " + pages.printed_ending_reason + "; " + printed,
    whoRunsIt(serving)
  ];
}
