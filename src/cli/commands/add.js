/*
 * read-when: Changing how lahe add puts the layer on a page and mints its token, or when a page's script line is wrong.
 */

import { ensureServer } from "../server/ensure-server.ts";

export * from "./add.ts";

export async function startHelper(host, port, dir, more) {
  const ensured = await ensureServer(dir, port, more);
  if (ensured.state === "failed") throw new Error(ensured.why);
  return ensured.health;
}
