/*
 * read-when: Changing the fallback tab icon, the Library's icon, or when a page's own icon is replaced.
 */

export const TAB_ICON_LINK =
  "<link rel=\"icon\" href=\"data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%2032%2032'%3E%3Crect%20width='32'%20height='32'%20rx='7'%20fill='%231a73e8'/%3E%3Cpath%20d='M9%204.5h10.5l6%206V26a1.5%201.5%200%200%201-1.5%201.5H9A1.5%201.5%200%200%201%207.5%2026V6A1.5%201.5%200%200%201%209%204.5z'%20fill='%23fff'/%3E%3Cpath%20d='M19.5%204.5v4.5a1.5%201.5%200%200%200%201.5%201.5h4.5'%20fill='%23cfe0fb'/%3E%3Cpath%20d='M11.5%208.5v8.5h6'%20fill='none'%20stroke='%231a73e8'%20stroke-width='2.6'%20stroke-linecap='square'/%3E%3Cpath%20d='M11.5%2021h10M11.5%2024.5h6.5'%20stroke='%239bbcf3'%20stroke-width='1.8'%20stroke-linecap='round'/%3E%3C/svg%3E\">";

export const LIBRARY_ICON_URI =
  "data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%2032%2032%27%3E%3Crect%20width=%2732%27%20height=%2732%27%20rx=%277%27%20fill=%27%2323262b%27/%3E%3Cpath%20d=%27M7%208h4v15H7zM12.5%2010h4v13h-4z%27%20fill=%27%23fff%27/%3E%3Cpath%20d=%27M18.2%2010.6l3.8-1.2%204.1%2013.1-3.8%201.2z%27%20fill=%27%235b9bff%27/%3E%3Cpath%20d=%27M5.5%2024h21v2h-21z%27%20fill=%27%23fff%27/%3E%3C/svg%3E";
export const LIBRARY_LINK: string = '<link rel="icon" href="' + LIBRARY_ICON_URI + '">';

const LINK_TAG = /<link\b[^>]*>/gi;
const REL_ATTR = /\brel\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i;
const ANCHORS: readonly RegExp[] = [/<head\b[^>]*>/i, /<html\b[^>]*>/i, /<!doctype\b[^>]*>/i];

function relTokens(tag: string): string[] {
  const rel = REL_ATTR.exec(tag);
  if (rel === null) return [];
  return (rel[1] ?? rel[2] ?? rel[3] ?? "").toLowerCase().split(/\s+/);
}

export function hasTabIcon(html: string): boolean {
  return Array.from(html.matchAll(LINK_TAG), (tag) => tag[0]).some((tag) =>
    relTokens(tag).some((token) => token === "icon" || token.endsWith("-icon"))
  );
}

export function withTabIcon(html: string): string {
  if (hasTabIcon(html)) return html;
  for (const anchor of ANCHORS) {
    const found = anchor.exec(html);
    if (found === null) continue;
    const at = found.index + found[0].length;
    return html.slice(0, at) + "\n" + TAB_ICON_LINK + html.slice(at);
  }
  return TAB_ICON_LINK + "\n" + html;
}
