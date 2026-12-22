/*
 * read-when: Changing how a region is labeled for display, or when an item with a dead anchor reads as healthy.
 */

import type { LostAnchor } from "../../../contract/record.ts";
import { nowIso } from "../../../domain/mint.ts";
import { normalizeText } from "../../../domain/text.ts";

export const LABEL_MAX = 80;

export interface RegionDescriptor {
  readonly authorName?: string | null;
  readonly id?: string | null;
  readonly ariaLabel?: string | null;
  readonly name?: string | null;
  readonly heading?: string | null;
  readonly ordinal?: number | null;
  readonly tag?: string | null;
  readonly text?: string | null;
}

export type LabelSource =
  | "author_attribute"
  | "id"
  | "aria_label"
  | "element_name"
  | "heading_ordinal"
  | "tag_ordinal"
  | "text_snippet";

export interface RegionLabel {
  readonly label: string;
  readonly source: LabelSource;
}

export interface LabelSlot {
  label?: string | null;
  label_source?: string;
}

export interface MintOutcome {
  readonly ok?: boolean;
  readonly failure?: { readonly failureCode?: string; readonly reason?: string | null } | null;
  readonly text_unique?: boolean;
  readonly stamp?: string | null;
  readonly not_unique_reason?: string | null;
}

interface Source {
  readonly source: LabelSource;
  readonly get: (descriptor: RegionDescriptor) => string | null | undefined;
}

const SOURCES: readonly Source[] = [
  { source: "author_attribute", get: (d) => d.authorName },
  { source: "id", get: (d) => d.id },
  { source: "aria_label", get: (d) => d.ariaLabel },
  { source: "element_name", get: (d) => (d.name && d.tag ? d.tag + " " + d.name : d.name) },
  { source: "heading_ordinal", get: (d) => (d.heading ? d.heading + ", " + (d.tag || "block") + " " + String(d.ordinal || 1) : null) },
  { source: "tag_ordinal", get: (d) => (d.tag ? d.tag + " " + String(d.ordinal || 1) : null) },
  { source: "text_snippet", get: (d) => (d.text ? normalizeText(d.text).slice(0, 40) : null) }
];

export function labelFor(descriptor: RegionDescriptor): RegionLabel {
  for (const { source, get } of SOURCES) {
    const raw = get(descriptor);
    if (typeof raw !== "string" || !raw.trim()) continue;
    const label = normalizeText(raw);
    return { label: label.length <= LABEL_MAX ? label : label.slice(0, LABEL_MAX - 1) + "\u2026", source };
  }
  throw new Error("labelFor: no label source produced a label for " + JSON.stringify(descriptor));
}

export function pinLabel<T extends LabelSlot>(region: T, descriptor: RegionDescriptor): T {
  if (typeof region.label === "string" && region.label) return region;
  const { label, source } = labelFor(descriptor);
  region.label = label;
  region.label_source = source;
  return region;
}

function lost(code: string, reason: string | null | undefined): LostAnchor {
  return { code, reason: reason || null, at: nowIso() };
}

export function lostFromMint(ref: MintOutcome | null | undefined): LostAnchor | null {
  if (!ref) return lost("ANCHOR_NO_TEXT_MATCH", null);
  if (ref.ok !== true) return lost(ref.failure?.failureCode || "ANCHOR_NO_TEXT_MATCH", ref.failure?.reason);
  if (ref.text_unique !== false || ref.stamp) return null;
  const ambiguous = ref.not_unique_reason === "not_unique_in_containing_block";
  return lost(ambiguous ? "ANCHOR_AMBIGUOUS" : "ANCHOR_NO_TEXT_MATCH", ref.not_unique_reason);
}
