/*
 * read-when: Changing how text is escaped into a page, or which entities are read back out of one.
 */

const NAMED_ENTITIES: ReadonlyMap<string, string> = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
  ["nbsp", " "]
]);

export function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function fromCodePoint(whole: string, digits: string, radix: number): string {
  const code = parseInt(digits, radix);
  return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
}

export function decodeEntities(text: string): string {
  return text
    .replace(/&#[xX]([0-9a-fA-F]+);/g, (whole: string, hex: string) => fromCodePoint(whole, hex, 16))
    .replace(/&#(\d+);/g, (whole: string, decimal: string) => fromCodePoint(whole, decimal, 10))
    .replace(/&([a-zA-Z]+);/g, (whole: string, name: string) => NAMED_ENTITIES.get(name.toLowerCase()) ?? whole);
}
