/*
 * read-when: Changing a request the Library page sends to the server, or how it reads a refusal or a lost connection.
 */

import { CLIENT_CATALOG, HEADER, JSON_CONTENT_TYPE } from "../../contract/headers.ts";
import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { route } from "../../contract/routes.ts";
import type { Answer } from "./answers.ts";
import type { Failed, NoAnswer, Refused } from "./state.ts";

export type LibraryPost = "catalog.open" | "catalog.star" | "catalog.rename" | "catalog.request";
export type ListAnswer = { readonly ok: true; readonly text: string } | Failed;
export type Fetch = (path: string, init: RequestInit) => Promise<Pick<Response, "ok" | "status" | "text">>;

export interface ServerClient {
  readonly list: (since: string | null) => Promise<ListAnswer>;
  readonly post: (name: LibraryPost, body: object) => Promise<Answer>;
}

interface Received {
  readonly ok: boolean;
  readonly status: number;
  readonly text: string;
}

const NO_ANSWER: NoAnswer = { ok: false, reason: "no-answer" };

function jsonObject(text: string): JsonObject | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  return isJsonObject(value) ? value : null;
}

function refused(received: Received): Refused {
  const error = jsonObject(received.text)?.["error"];
  const field = (name: string): string | null => {
    const value = isJsonObject(error) ? error[name] : null;
    return typeof value === "string" ? value : null;
  };
  return { ok: false, reason: "refused", status: received.status, code: field("code"), message: field("message"), remedy: field("remedy") };
}

export function createServerClient(token: string, fetch: Fetch): ServerClient {
  const headers = { [HEADER.CLIENT]: CLIENT_CATALOG, [HEADER.TOKEN]: token };

  async function send(path: string, method: string, body: object | null): Promise<Received | null> {
    const init: RequestInit = {
      method,
      headers: body === null ? headers : { ...headers, [HEADER.CONTENT_TYPE]: JSON_CONTENT_TYPE },
      credentials: "same-origin",
      cache: "no-store",
      ...(body === null ? {} : { body: JSON.stringify(body) })
    };
    try {
      const response = await fetch(path, init);
      return { ok: response.ok, status: response.status, text: await response.text() };
    } catch {
      return null;
    }
  }

  return {
    list: async (since) => {
      const { path, method } = route("catalog.list");
      const asked = since === null ? path : path + "?since=" + encodeURIComponent(since);
      const received = await send(asked, method, null);
      if (received === null) return NO_ANSWER;
      return received.ok ? { ok: true, text: received.text } : refused(received);
    },
    post: async (name, body) => {
      const { path, method } = route(name);
      const received = await send(path, method, body);
      if (received === null) return NO_ANSWER;
      return received.ok ? { ok: true, body: jsonObject(received.text) ?? {} } : refused(received);
    }
  };
}
