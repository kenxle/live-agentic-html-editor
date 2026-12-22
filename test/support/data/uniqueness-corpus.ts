/*
 * read-when: Changing the uniqueness corpus, or when the predicate or the anchor engine disagrees with it.
 */

import { MATCH } from "../../../src/browser/review-layer/anchoring/uniqueness.ts";
import type { BindReason, Candidate, ContextReference, RefuseReason } from "../../../src/browser/review-layer/anchoring/uniqueness.ts";
import { normalizeText } from "../../../src/domain/text.ts";

export interface CorpusReference extends ContextReference {
  readonly probe: string;
  readonly path: number;
  readonly heading?: string | null;
}

export interface CorpusCase {
  readonly name: string;
  readonly expect: { readonly bound: boolean; readonly reason: BindReason | RefuseReason };
  readonly why: string;
  readonly blocks: readonly string[];
}

export const ORIGINAL: readonly string[] = [
  "Steady Thread sends check-ins your clients actually answer.",
  "The trainer writes the plan. Acey writes the messages.",
  "Every message goes out under the trainer's name.",
  "Pricing starts at thirty five dollars a month."
];

export const REFERENCE: CorpusReference = {
  probe: "The trainer writes the plan. Acey writes the messages.",
  prefix: "Steady Thread sends check-ins your clients actually answer.",
  suffix: "Every message goes out under the trainer's name.",
  path: 1
};

export const CASES: readonly CorpusCase[] = [
  {
    name: "text_and_path_unchanged",
    expect: { bound: true, reason: "unique" },
    why: "the ordinary case. Nothing moved, so exactly one candidate matches the probe",
    blocks: [...ORIGINAL]
  },
  {
    name: "rewrapped_and_reformatted",
    expect: { bound: true, reason: "unique" },
    why:
      "R16. A build rewrapped the paragraph and doubled the indentation. The one normalizer collapses " +
      "whitespace, so the probe still matches exactly",
    blocks: [
      "Steady Thread sends check-ins your clients\n   actually answer.",
      "  The trainer writes the plan.\n\tAcey writes\n   the messages.  ",
      "Every message goes out\nunder the trainer's name.",
      "Pricing starts at thirty five dollars a month."
    ]
  },
  {
    name: "sibling_inserted_above",
    expect: { bound: true, reason: "unique" },
    why:
      "the structural path is now wrong (the region moved from index 1 to index 2) and the stored prefix no " +
      "longer matches. Neither matters: the text is still unique, so it binds. This is the case a path-first " +
      "ladder gets wrong",
    blocks: [
      "A new opening line an agent added.",
      "Steady Thread sends check-ins your clients actually answer.",
      "The trainer writes the plan. Acey writes the messages.",
      "Every message goes out under the trainer's name.",
      "Pricing starts at thirty five dollars a month."
    ]
  },
  {
    name: "region_text_fully_rewritten",
    expect: { bound: false, reason: "no_text_match" },
    why: "an agent rewrote the sentence. Nothing matches the probe, so nothing is written and the card says so",
    blocks: [
      "Steady Thread sends check-ins your clients actually answer.",
      "Coaches set the direction and the assistant drafts each note.",
      "Every message goes out under the trainer's name.",
      "Pricing starts at thirty five dollars a month."
    ]
  },
  {
    name: "region_deleted",
    expect: { bound: false, reason: "no_text_match" },
    why: "the paragraph is gone. Same verdict as a rewrite, and the reviewer's text is kept either way",
    blocks: [
      "Steady Thread sends check-ins your clients actually answer.",
      "Every message goes out under the trainer's name.",
      "Pricing starts at thirty five dollars a month."
    ]
  },
  {
    name: "same_paragraph_duplicated",
    expect: { bound: false, reason: "ambiguous" },
    why:
      "the dangerous case. Two exact matches with symmetric context. Any scalar score rates both high and " +
      "picks one; the predicate fails closed. D3 Law 1 exists for exactly this",
    blocks: [
      "Steady Thread sends check-ins your clients actually answer.",
      "The trainer writes the plan. Acey writes the messages.",
      "Every message goes out under the trainer's name.",
      "Steady Thread sends check-ins your clients actually answer.",
      "The trainer writes the plan. Acey writes the messages.",
      "Every message goes out under the trainer's name."
    ]
  },
  {
    name: "duplicated_but_context_distinguishes",
    expect: { bound: true, reason: "context_eliminated_rivals" },
    why:
      "the same text twice, but only one copy has the stored neighbors. Context eliminates the rival " +
      "outright, which is a different thing from scoring it lower",
    blocks: [
      "An unrelated opening.",
      "The trainer writes the plan. Acey writes the messages.",
      "A different closing.",
      "Steady Thread sends check-ins your clients actually answer.",
      "The trainer writes the plan. Acey writes the messages.",
      "Every message goes out under the trainer's name."
    ]
  }
];

export function candidatesFromBlocks(blocks: readonly string[], reference: CorpusReference): Candidate<number>[] {
  const probe = normalizeText(reference.probe);
  return blocks.flatMap((block, index) => {
    const text = normalizeText(block);
    const contains = probe !== "" && text !== "" && (text.includes(probe) || probe.includes(text));
    if (text !== probe && !contains) return [];
    return [
      {
        key: index,
        match: text === probe ? MATCH.EXACT : MATCH.CONTAINS,
        prefix: blocks[index - 1] ?? null,
        suffix: blocks[index + 1] ?? null,
        structure: reference.path === index,
        heading: reference.heading !== undefined && reference.heading !== null
      }
    ];
  });
}
