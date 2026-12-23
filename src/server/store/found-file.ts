/*
 * read-when: Reading a small JSON file of the state folder where "not there" and "could not be read just now" must not be mixed up.
 */

import fs from "node:fs";
import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";

export type Found<T> =
  | { readonly state: "read"; readonly value: T }
  | { readonly state: "none" }
  | { readonly state: "damaged" }
  | { readonly state: "unreadable"; readonly why: string };

export type ReadText = (file: string, encoding: "utf8") => string;

function codeOf(error: unknown): unknown {
  return error instanceof Error && "code" in error ? error.code : null;
}

export function isMissing(error: unknown): boolean {
  const code = codeOf(error);
  return code === "ENOENT" || code === "ENOTDIR";
}

export function whyOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function findJson(file: string, readFile: ReadText = (name, encoding) => fs.readFileSync(name, encoding)): Found<JsonObject> {
  let text: string;
  try {
    text = readFile(file, "utf8");
  } catch (error) {
    if (isMissing(error)) return { state: "none" };
    return codeOf(error) === "EISDIR" ? { state: "damaged" } : { state: "unreadable", why: whyOf(error) };
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { state: "damaged" };
  }
  return isJsonObject(value) ? { state: "read", value } : { state: "damaged" };
}

export function findOwnJson(file: string, readFile?: ReadText): Found<JsonObject> {
  try {
    if (fs.lstatSync(file).isSymbolicLink()) return { state: "damaged" };
  } catch (error) {
    return isMissing(error) ? { state: "none" } : { state: "unreadable", why: whyOf(error) };
  }
  return findJson(file, readFile);
}
