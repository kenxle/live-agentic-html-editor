/*
 * read-when: An edit carries the wrong region, heading or page.
 */

import type { PageView } from "../../../domain/page-identity.ts";
import { placeOfElement } from "../review/comment-target.ts";
import type { EditOrigin } from "./edit-record.ts";

export type EditPage = Partial<Pick<PageView, "origin" | "path" | "title" | "seq" | "source_hint">>;

export function originOf(element: Element, page: Document, view: EditPage | null): EditOrigin {
  const { region, context } = placeOfElement(element, page);
  return {
    page_origin: view?.origin ?? "",
    page_path: view?.path ?? "",
    page_title: view?.title ?? null,
    page_seq: view?.seq ?? null,
    source_hint: view?.source_hint ?? null,
    region,
    context: { ...context, quote: null }
  };
}
