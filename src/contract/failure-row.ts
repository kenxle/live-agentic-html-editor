/*
 * read-when: Changing what a failure's row in the table can say: how serious it is, where it shows, or what its chip offers.
 */

export const SEVERITY = { BLOCKING: "blocking", WARNING: "warning", INFO: "info" } as const;
export type Severity = (typeof SEVERITY)[keyof typeof SEVERITY];

export const SURFACE = { FAILURES_LIST: "failures_list", CARD: "card", CLI: "cli" } as const;
export type Surface = (typeof SURFACE)[keyof typeof SURFACE];

export type ChipActionName = "takeover";
export interface ChipAction {
  readonly label: string;
  readonly action: ChipActionName;
}
export type ChipOffer =
  | { readonly kind: "none" }
  | { readonly kind: "copy" }
  | ({ readonly kind: "action" } & ChipAction);

export interface FailureDefinition {
  readonly severity: Severity;
  readonly persistent: boolean;
  readonly surface: Surface;
  readonly message: string;
  readonly remedy: string | null;
  readonly standing: boolean;
  readonly folded: boolean;
  readonly offer: ChipOffer;
}

interface RowOptions {
  readonly standing?: true;
  readonly folded?: true;
  readonly offer?: ChipOffer;
}

const NO_OFFER: ChipOffer = { kind: "none" };
export const COPY_OFFER: ChipOffer = { kind: "copy" };
export const TAKEOVER_OFFER: ChipOffer = { kind: "action", label: "Review here", action: "takeover" };

export function row(
  severity: Severity,
  persistent: boolean,
  surface: Surface,
  message: string,
  remedy: string | null,
  options: RowOptions = {}
): FailureDefinition {
  return {
    severity,
    persistent,
    surface,
    message,
    remedy,
    standing: options.standing === true,
    folded: options.folded === true,
    offer: options.offer ?? NO_OFFER
  };
}
