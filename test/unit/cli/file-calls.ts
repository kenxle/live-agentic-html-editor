/*
 * read-when: Writing a test that counts the file calls of a lahe command, or that needs a state folder with many reviews.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";

const COUNTED = ["readFileSync", "openSync", "readSync", "statSync", "lstatSync", "existsSync", "readdirSync", "writeFileSync", "writeSync", "appendFileSync"] as const;

export type FileCalls = Readonly<Record<(typeof COUNTED)[number], number>>;

export async function fileCalls(t: TestContext, run: () => unknown): Promise<FileCalls> {
  const mocks = COUNTED.map((name) => ({ name, counted: t.mock.method(fs, name) }));
  const counts = { readFileSync: 0, openSync: 0, readSync: 0, statSync: 0, lstatSync: 0, existsSync: 0, readdirSync: 0, writeFileSync: 0, writeSync: 0, appendFileSync: 0 };
  try {
    await run();
  } finally {
    for (const { name, counted } of mocks) {
      counts[name] = counted.mock.callCount();
      counted.mock.restore();
    }
  }
  return counts;
}

export function tempFolder(t: TestContext): string {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-cli-")));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

export function addReviews(dir: string, count: number, session: string, ended: boolean): void {
  for (let i = 0; i < count; i += 1) {
    const folder = path.join(dir, "reviews", "r_" + session + "_" + String(i));
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, "meta.json"), JSON.stringify({ agent_session_id: session }));
    fs.writeFileSync(path.join(folder, "review.json"), JSON.stringify({ review: ended ? { ended_at: "2026-12-01T00:00:00.000Z" } : {} }));
  }
}
