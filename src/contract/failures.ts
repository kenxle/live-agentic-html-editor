/*
 * read-when: Adding or changing a failure code, its words or its chip, or finding what a failure in the rail, on a card or in the CLI means.
 */

import { ALIASES } from "./failure-codes.ts";
import type { FailureAlias, FailureCode, FailureName } from "./failure-codes.ts";
import type { ChipAction, FailureDefinition, Severity, Surface } from "./failure-row.ts";
import { CODES } from "./failure-table.ts";

export type FailureDetail =
  | string
  | number
  | boolean
  | null
  | readonly FailureDetail[]
  | { readonly [key: string]: FailureDetail };

export interface Failure {
  readonly code: FailureName;
  readonly canonical_code: FailureCode;
  readonly severity: Severity;
  readonly persistent: boolean;
  readonly standing: boolean;
  readonly surface: Surface;
  readonly message: string;
  readonly remedy: string | null;
  readonly detail: FailureDetail;
  readonly at: string;
}

export interface StorageQuotaError {
  readonly failure: Failure;
}

export const ANCHOR_FAILURE_CODES: readonly FailureCode[] = [
  "ANCHOR_NO_TEXT_MATCH",
  "ANCHOR_AMBIGUOUS",
  "ANCHOR_STRUCTURE_ONLY",
  "ANCHOR_LOST",
  "CHOICE_GROUP_GONE",
  "CHOICE_GROUP_TWICE"
];

function isAlias(name: FailureName): name is FailureAlias {
  return Object.hasOwn(ALIASES, name);
}

function unknownName(name: unknown): Error {
  return new Error("unknown failure code: " + String(name) + ". Add it to src/contract/failures.ts");
}

export function isFailureName(value: unknown): value is FailureName {
  return typeof value === "string" && (Object.hasOwn(CODES, value) || Object.hasOwn(ALIASES, value));
}

export function canonical(name: FailureName): FailureCode {
  return isAlias(name) ? ALIASES[name] : name;
}

export function describe(name: FailureName): FailureDefinition {
  const code = canonical(name);
  if (!Object.hasOwn(CODES, code)) throw unknownName(name);
  return CODES[code];
}

export function failure(name: FailureName, detail?: FailureDetail): Failure {
  const definition = describe(name);
  return {
    code: name,
    canonical_code: canonical(name),
    severity: definition.severity,
    persistent: definition.persistent,
    standing: definition.standing,
    surface: definition.surface,
    message: definition.message,
    remedy: definition.remedy,
    detail: detail ?? null,
    at: new Date().toISOString()
  };
}

export function chipAction(code: string): ChipAction | null {
  if (!isFailureName(code)) return null;
  const offer = CODES[canonical(code)].offer;
  return offer.kind === "action" ? { label: offer.label, action: offer.action } : null;
}

export function isCopyable(code: string): boolean {
  return isFailureName(code) && CODES[canonical(code)].offer.kind === "copy";
}

export function isFolded(code: string): boolean {
  return isFailureName(code) && CODES[canonical(code)].folded;
}

export function isStanding(code: string): boolean {
  return isFailureName(code) && CODES[canonical(code)].standing;
}

export function isStorageQuota(err: unknown): err is StorageQuotaError {
  if (typeof err !== "object" || err === null || !("failure" in err)) return false;
  const inner = err.failure;
  return typeof inner === "object" && inner !== null && "code" in inner && inner.code === "STORAGE_QUOTA";
}

export function tolerateStorageQuota(
  run: () => void,
  report?: ((reported: Failure) => void) | null
): Failure | null {
  try {
    run();
    return null;
  } catch (err: unknown) {
    if (!isStorageQuota(err)) throw err;
    if (typeof report === "function") {
      try {
        report(err.failure);
      } catch (reportErr: unknown) {
        if (!isStorageQuota(reportErr)) throw reportErr;
      }
    }
    return err.failure;
  }
}
