/*
 * read-when: Changing how a command asks the server for a page's address, or proves who it is.
 */

import { HEADER } from "../../contract/headers.ts";
import { isJsonObject } from "../../contract/json-object.ts";
import { readCliSecret } from "../../server/sites/cli-secret.ts";
import { visible } from "../../server/store/server-log.ts";
import { askOurs } from "../server/ask-ours.ts";
import type { Asked } from "../server/ask-server.ts";
import type { SiteAsked } from "./site-plan.ts";

export type Bound =
  | { readonly state: "bound"; readonly url: string; readonly root: string | null }
  | { readonly state: "failed"; readonly why: string; readonly unanswered: boolean };

function whyNoAddress(asked: Asked): string {
  switch (asked.state) {
    case "refused":
      return ": " + visible(asked.why);
    case "nobody":
      return ": it is not running";
    case "answered":
      return ": its answer named none";
    case "silent":
      return " (" + visible(asked.why) + "). It was left running and the review is on disk, so run the same command again";
  }
}

export async function bindSite(dir: string, port: number, review: string, site: SiteAsked, session?: string | null): Promise<Bound> {
  const secret = readCliSecret(dir);
  if (secret === null) {
    return {
      state: "failed",
      why: "the helper has not written its CLI secret into " + dir + "; is it running from this clone?",
      unanswered: false
    };
  }
  const asked = await askOurs({
    dir,
    port,
    route: "site.bind",
    about: "site.bind, review " + review,
    headers: { [HEADER.CLI_SECRET]: secret },
    body: {
      review,
      root: site.root,
      mode: site.mode,
      entry: site.entry,
      mounts: site.mounts,
      linked: site.linked,
      containing: site.served === "file",
      stamp: site.stamp
    },
    session
  });
  const answer = asked.state === "answered" && isJsonObject(asked.body) ? asked.body : {};
  const { url, root } = answer;
  if (typeof url === "string") return { state: "bound", url: visible(url), root: typeof root === "string" ? visible(root) : null };
  return { state: "failed", why: "the helper did not give this page an address" + whyNoAddress(asked), unanswered: asked.state === "silent" };
}
