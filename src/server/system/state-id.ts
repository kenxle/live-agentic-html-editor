/*
 * read-when: Changing how a state folder is told from another one, or when a command says the server uses a different state folder.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import { isJsonObject } from "../../contract/json-object.ts";
import { FILE_MODE, ensureDir, stateIdPath } from "../store/state-dir.ts";

export type TokenRead =
  | { readonly state: "token"; readonly token: string }
  | { readonly state: "missing" }
  | { readonly state: "unreadable" };

export function readToken(dir: string): TokenRead {
  try {
    const token = fs.readFileSync(stateIdPath(dir), "utf8").trim();
    return token === "" ? { state: "unreadable" } : { state: "token", token };
  } catch (error) {
    const missing = error instanceof Error && "code" in error && error.code === "ENOENT";
    return { state: missing ? "missing" : "unreadable" };
  }
}

export function stateToken(dir: string): string | null {
  const existing = readToken(dir);
  if (existing.state === "token") return existing.token;
  try {
    ensureDir(dir);
    fs.writeFileSync(stateIdPath(dir), crypto.randomBytes(16).toString("hex") + "\n", { flag: "wx", mode: FILE_MODE });
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) return null;
  }
  const written = readToken(dir);
  return written.state === "token" ? written.token : null;
}

export function stateFolderMismatch(dir: string, live: unknown): boolean {
  if (!isJsonObject(live)) return false;
  const theirs = live["state_id"];
  if (typeof theirs !== "string" || theirs === "") return false;
  const ours = stateToken(dir);
  return ours !== null && theirs !== ours;
}

export function differentFolderSentence(host: string, port: number, dir: string): string {
  return (
    "the helper on " +
    host +
    ":" +
    String(port) +
    " uses a different state folder than " +
    dir +
    ". Point this command at that helper's folder (--state-dir, or LAHE_STATE_DIR), or use another --port"
  );
}
