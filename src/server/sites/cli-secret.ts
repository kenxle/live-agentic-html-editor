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

type Found = { readonly kind: "secret"; readonly secret: string } | { readonly kind: "none" | "unreadable" };

function find(dir: string): Found {
  let value: string;
  try {
    value = fs.readFileSync(secretPath(dir), "utf8").trim();
  } catch (error) {
    const code = error instanceof Error && "code" in error ? error.code : undefined;
    return { kind: code === "ENOENT" || code === "EISDIR" ? "none" : "unreadable" };
  }
  return SECRET.test(value) ? { kind: "secret", secret: value } : { kind: "none" };
}

export function readCliSecret(dir: string): string | null {
  const found = find(dir);
  return found.kind === "secret" ? found.secret : null;
}

export function ensureCliSecret(dir: string): string | null {
  const found = find(dir);
  if (found.kind === "secret") return found.secret;
  if (found.kind === "unreadable") return null;
  const secret = crypto.randomBytes(32).toString("hex");
  ensureDir(dir);
  writeAtomic(secretPath(dir), secret + "\n");
  return secret;
}
