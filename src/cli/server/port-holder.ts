/*
 * read-when: Changing how a command tells that a port is taken before a server is started.
 */

import net from "node:net";
import { DEFAULT_HOST } from "../../contract/server-address.ts";

const LOOK_MS = 1000;

type Look = "taken" | "free" | "no answer";

function look(port: number, withinMs: number): Promise<Look> {
  return new Promise((resolve) => {
    const socket = net.connect({ host: DEFAULT_HOST, port });
    const say = (what: Look): void => {
      socket.destroy();
      resolve(what);
    };
    socket.setTimeout(withinMs, () => {
      say("no answer");
    });
    socket.once("connect", () => {
      say("taken");
    });
    socket.once("error", () => {
      say("free");
    });
  });
}

function cannotBind(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => {
      resolve(true);
    });
    server.listen(port, DEFAULT_HOST, () => {
      server.close(() => {
        resolve(false);
      });
    });
  });
}

export async function portTaken(port: number, withinMs: number = LOOK_MS): Promise<boolean> {
  const seen = await look(port, withinMs);
  return seen === "no answer" ? cannotBind(port) : seen === "taken";
}
