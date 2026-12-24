/*
 * read-when: Changing src/cli/reply/write-replies.ts, or when an answer is written twice, half or not at all.
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { runReply } from "../../../../src/cli/reply/run-reply.ts";
import { BIN } from "../../../../src/cli/server/clone.ts";
import { addReviews, fileCalls, tempFolder } from "../file-calls.ts";

const REVIEW = "rev_a";
const HANDLED = ["--item", "itm_a", "--rev", "1", "--status", "handled", "--text", "Done."];
const LINE = '{"item":"itm_a","rev":1,"status":"handled","text":"Done."}\n';
const EARLIER = '{"item":"itm_0","rev":1,"status":"handled"}\n';

interface World {
  readonly dir: string;
  readonly file: string;
  run(args: readonly string[]): Promise<{ readonly code: number; readonly out: string; readonly err: string }>;
}

function world(t: TestContext): World {
  const dir = tempFolder(t);
  fs.mkdirSync(path.join(dir, "reviews", REVIEW), { recursive: true });
  return {
    dir,
    file: path.join(dir, "reviews", REVIEW, "replies.jsonl"),
    async run(args) {
      let out = "";
      let err = "";
      const code = await runReply(["--review", REVIEW, "--state-dir", dir, ...args], {
        stdinIsTty: true,
        stdout: (text) => {
          out += text;
        },
        stderr: (text) => {
          err += text;
        }
      });
      return { code, out, err };
    }
  };
}

function failsWith(code: string): Error {
  return Object.assign(new Error(code + ": made up"), { code });
}

test("a disk that fills up in the middle of a batch leaves none of it, and the same command again writes it once", (t) => {
  const w = world(t);
  fs.writeFileSync(w.file, EARLIER);
  const batch = [1, 2, 3].map((n) => ({ item: "itm_" + String(n), rev: 1, status: "handled", text: "x".repeat(2000) }));
  const run = (shell: string): ReturnType<typeof spawnSync> =>
    spawnSync("bash", ["-c", shell + 'exec "$@"', "bash", process.execPath, BIN, "reply", "--review", REVIEW, "--batch", "--state-dir", w.dir], {
      input: JSON.stringify(batch),
      encoding: "utf8"
    });
  const full = run("trap '' XFSZ; ulimit -f 3; ");
  assert.equal(full.status, 4);
  assert.equal(full.stdout, "");
  assert.match(String(full.stderr), /^lahe reply: could not append to .*EFBIG[^.]*\n$/);
  assert.equal(fs.readFileSync(w.file, "utf8"), EARLIER);

  assert.equal(run("").status, 0);
  const lines = fs.readFileSync(w.file, "utf8").trimEnd().split("\n");
  assert.deepEqual(lines.map((line) => line.slice(0, 15)), ['{"item":"itm_0"', '{"item":"itm_1"', '{"item":"itm_2"', '{"item":"itm_3"']);
});

test("a half-written answer is not cut off when another agent has written after it, and the command says that it is there", async (t) => {
  const w = world(t);
  const { writeSync } = fs;
  let calls = 0;
  t.mock.method(fs, "writeSync", (fd: number, bytes: Uint8Array) => {
    calls += 1;
    if (calls > 1) throw failsWith("ENOSPC");
    const wrote = writeSync(fd, bytes, 0, 10);
    fs.appendFileSync(w.file, "\n" + EARLIER);
    return wrote;
  });
  const said = await w.run(HANDLED);
  assert.equal(said.code, 4);
  assert.equal(said.out, "");
  assert.match(said.err, /ENOSPC.*Part of it is in the file, so look there before you run this again\n$/);
  assert.equal(fs.readFileSync(w.file, "utf8"), LINE.slice(0, 10) + "\n" + EARLIER);
});

test("a last line that somebody left without its end does not swallow the answer", async (t) => {
  const w = world(t);
  fs.writeFileSync(w.file, EARLIER.trimEnd());
  assert.equal((await w.run(HANDLED)).code, 0);
  assert.equal(fs.readFileSync(w.file, "utf8"), EARLIER + LINE);
});

test("nothing that comes after the write makes the command fail: an agent would write the answer again", async (t) => {
  const w = world(t);
  fs.writeFileSync(path.join(w.dir, "reviews", REVIEW, "events.jsonl"), "not an event\n");
  fs.writeFileSync(path.join(w.dir, "agent-sessions"), "a file where a folder belongs");
  const said = await w.run([...HANDLED, "--session", "s_a"]);
  assert.deepEqual({ code: said.code, out: said.out }, { code: 0, out: '{"item":"itm_a","status":"handled"}\n' });
  assert.equal(fs.readFileSync(w.file, "utf8"), LINE);
});

test("a review folder that cannot be looked at just now is not an unknown review", async (t) => {
  const w = world(t);
  const { statSync } = fs;
  const mocked = t.mock.method(fs, "statSync", (file: string) => {
    if (file.endsWith(REVIEW)) throw failsWith("EMFILE");
    return statSync(file);
  });
  const said = await w.run(HANDLED);
  assert.deepEqual(said, { code: 4, out: "", err: "lahe reply: EMFILE: made up\n" });
  assert.equal(fs.existsSync(w.file), false);
  mocked.mock.restore();
  assert.equal((await w.run(HANDLED)).code, 0);
});

test("a reply file that is a symlink is refused", async (t) => {
  const w = world(t);
  const elsewhere = path.join(w.dir, "elsewhere");
  fs.writeFileSync(elsewhere, "");
  fs.symlinkSync(elsewhere, w.file);
  const said = await w.run(HANDLED);
  assert.equal(said.code, 4);
  assert.match(said.err, /refusing to follow a symlink/);
  assert.equal(fs.readFileSync(elsewhere, "utf8"), "");
});

test("an answer costs the same with 500 reviews and with 5,000", async (t) => {
  const counts = [];
  for (const reviews of [500, 5000]) {
    const w = world(t);
    addReviews(w.dir, reviews, "s_other", false);
    counts.push(await fileCalls(t, () => w.run(HANDLED)));
  }
  assert.deepEqual(counts[0], counts[1]);
  assert.equal(counts[0]?.readdirSync, 0);
  assert.equal(counts[0].writeSync, 1);
});
