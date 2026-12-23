/*
 * read-when: Changing the CLI secret file: how it is made and read, or why lahe commands are refused for want of it.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ensureDir, writeAtomic } from "../store/state-dir.ts";

const SECRET_FILE = "cli-secret";
const SECRET = /^[a-f0-9]{64}$/;

export function secretPath(dir: string): string {
  return path.join(dir, SECRET_FILE);
}

export function readCliSecret(dir: string): string | null {
  try {
    const value = fs.readFileSync(secretPath(dir), "utf8").trim();
    return SECRET.test(value) ? value : null;
  } catch {
    return null;
  }
}

export function ensureCliSecret(dir: string): string {
  const existing = readCliSecret(dir);
  if (existing !== null) return existing;
  const secret = crypto.randomBytes(32).toString("hex");
  ensureDir(dir);
  writeAtomic(secretPath(dir), secret + "\n");
  return secret;
}

export function createHeldSecret(dir: string): () => string | null {
  const file = secretPath(dir);
  let held: { readonly key: string; readonly value: string | null } | null = null;
  return () => {
    const stat = fs.statSync(file, { throwIfNoEntry: false });
    if (stat === undefined) return null;
    const key = String(stat.size) + ":" + String(stat.mtimeMs) + ":" + String(stat.ino);
    if (held?.key !== key) held = { key, value: readCliSecret(dir) };
    return held.value;
  };
}
