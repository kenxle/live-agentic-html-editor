/*
 * read-when: Changing the read-only list of comments filed in another review.
 */

import { isJsonObject } from "../../../../contract/json-object.ts";
import type { JsonObject } from "../../../../contract/json-object.ts";
import { STATE } from "../../../../contract/record.ts";
import { setAttribute, setHidden } from "../elements.ts";
import type { MakeElement } from "../turn.ts";

export interface FiledElsewhere {
  readonly node: HTMLElement;
  draw(groups: unknown): number;
  count(): number;
}

function listOf(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function wordsOf(value: unknown, otherwise: string): string {
  return typeof value === "string" && value !== "" ? value : otherwise;
}

function stateLabel(state: unknown): string {
  if (typeof state !== "string" || state === "") return "";
  if (state === STATE.DRAFT) return "Draft, not sent";
  return state === STATE.READY || state === STATE.NOT_HANDLED ? "Open" : "Done";
}

function quoteOf(record: JsonObject): string {
  const region = record["region"];
  const label = isJsonObject(region) ? wordsOf(region["label"], "") : "";
  return label || wordsOf(record["before"], "");
}

export function createFiledElsewhere(make: MakeElement): FiledElsewhere {
  const node = make("section", "lahe-rail-others");
  setAttribute(node, "data-lahe-others", "");
  setAttribute(node, "aria-label", "Comments filed in another review");
  node.style.order = "8";
  const shown = new Set<string>();

  function card(key: string, record: JsonObject, id: string): HTMLElement {
    const made = make("div", "lahe-rail-othercard");
    setAttribute(made, "data-lahe-other-card", key + ":" + id);
    const kind = make("div", "lahe-rail-otherkind");
    kind.appendChild(make("span", undefined, wordsOf(record["kind"], "comment")));
    kind.appendChild(make("span", undefined, stateLabel(record["state"])));
    made.appendChild(kind);
    const quote = quoteOf(record);
    if (quote) made.appendChild(make("div", "lahe-rail-otherquote", quote));
    const note = wordsOf(record["note"], "");
    if (note) made.appendChild(make("div", "lahe-rail-othernote", note));
    return made;
  }

  function group(value: unknown): number {
    if (!isJsonObject(value)) return 0;
    const records = listOf(value["records"]);
    if (!records.length) return 0;
    const key = String(value["key"]);
    const box = make("div", "lahe-rail-othergroup");
    box.appendChild(make("span", "lahe-rail-footlabel", "Filed in another review"));
    const title = wordsOf(value["title"], "another review");
    const agent = wordsOf(value["agent"], "an agent");
    const from =
      "Filed with “" + title + "”, worked by " + agent +
      ". To work on these, ask your agent to pick that review up from the Library.";
    box.appendChild(make("p", "lahe-rail-otherfrom", from));
    let cards = 0;
    for (const record of records) {
      if (!isJsonObject(record) || typeof record["id"] !== "string") continue;
      box.appendChild(card(key, record, record["id"]));
      shown.add(key + "\u0000" + record["id"]);
      cards += 1;
    }
    node.appendChild(box);
    return cards;
  }

  return {
    node,
    draw: (groups) => {
      node.textContent = "";
      shown.clear();
      const cards = listOf(groups).reduce((sum: number, value) => sum + group(value), 0);
      setHidden(node, cards === 0);
      return cards;
    },
    count: () => shown.size
  };
}
