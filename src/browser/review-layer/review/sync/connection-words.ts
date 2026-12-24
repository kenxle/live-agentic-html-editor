/*
 * read-when: Changing the message a connection chip copies.
 */

import type { FailureCode } from "../../../../contract/failure-codes.ts";

export type ConnectionCode = Extract<
  FailureCode,
  | "HELPER_UNREACHABLE"
  | "CSP_REFUSED"
  | "SYNC_UNAUTHORIZED"
  | "SYNC_ORIGIN_NOT_ALLOWED"
  | "SYNC_NOT_STORED"
  | "PROTO_REVIEW_RETIRED"
>;

export interface PageFacts {
  readonly review: string;
  readonly href: string;
  readonly origin: string;
  readonly serverOrigin: string;
}

export function connectionDetail(code: ConnectionCode, page: PageFacts, said: string | null): string {
  const { review, href, origin, serverOrigin } = page;
  switch (code) {
    case "SYNC_ORIGIN_NOT_ALLOWED":
      return (
        "My Lahe review page " + href + " says its address is not registered. Register the origin " +
        origin + " for review " + review + ", then tell me to reload."
      );
    case "SYNC_UNAUTHORIZED":
      return (
        "My Lahe review page " + href + " is refused by Lahe at " + serverOrigin +
        ": the token on this copy of the page is not the one for review " + review +
        ". Run lahe review on the document again, then tell me to reload."
      );
    case "CSP_REFUSED":
      return (
        "My Lahe review page " + href + " cannot reach Lahe, because the page's content security policy blocks it. Add " +
        serverOrigin + " to connect-src in this app's development policy, then tell me to reload. This is review " + review + "."
      );
    case "SYNC_NOT_STORED":
      return (
        "Lahe at " + serverOrigin + " answered my review page " + href + " but did not store its work for review " +
        review + (said ? ": " + said : "") + ". Look at Lahe's log."
      );
    case "PROTO_REVIEW_RETIRED":
      return (
        "My Lahe review page " + href + " says that Lahe at " + serverOrigin + " has retired review " + review +
        ". If the file has a current review, reloading the page opens it."
      );
    case "HELPER_UNREACHABLE":
      return "No answer from " + serverOrigin + " for review " + review + (said ? ": " + said : "") + ".";
  }
}
