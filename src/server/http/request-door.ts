/*
 * read-when: Changing what happens to a request before its handler runs: while the server is starting, when many wait, or when its caller has left.
 */

import type { IncomingMessage, ServerResponse } from "node:http";

export interface DoorOptions {
  readonly whileStarting: (req: IncomingMessage, res: ServerResponse) => boolean;
  readonly arriving: (req: IncomingMessage) => void;
}

export interface Door {
  admit(req: IncomingMessage, res: ServerResponse, run: () => void): void;
  open(): void;
  empty(): Promise<void>;
  dropped(): number;
}

interface Waiting {
  readonly req: IncomingMessage;
  readonly res: ServerResponse;
  readonly run: () => void;
  readonly turn: number;
}

function onlyReads(req: IncomingMessage): boolean {
  return req.method === "GET" || req.method === "HEAD";
}

function callerLeft(one: Waiting): boolean {
  return one.res.destroyed || one.req.socket.destroyed;
}

export function createDoor(options: DoorOptions): Door {
  const waiting: Waiting[] = [];
  let isOpen = false;
  let pumping = false;
  let turn = 0;
  let dropped = 0;
  let onEmpty: (() => void)[] = [];

  function pump(): void {
    turn += 1;
    for (let next = waiting[0]; next !== undefined && next.turn < turn; next = waiting[0]) {
      waiting.shift();
      if (onlyReads(next.req) && callerLeft(next)) {
        dropped += 1;
        continue;
      }
      next.run();
      break;
    }
    if (waiting.length > 0) {
      setImmediate(pump);
      return;
    }
    pumping = false;
    const told = onEmpty;
    onEmpty = [];
    for (const tell of told) tell();
  }

  function start(): void {
    if (pumping || !isOpen || waiting.length === 0) return;
    pumping = true;
    setImmediate(pump);
  }

  return {
    admit(req, res, run) {
      if (!isOpen && options.whileStarting(req, res)) return;
      if (!onlyReads(req)) options.arriving(req);
      waiting.push({ req, res, run, turn: turn + 1 });
      start();
    },
    open() {
      isOpen = true;
      start();
    },
    empty() {
      if (!isOpen || waiting.length === 0) return Promise.resolve();
      return new Promise((resolve) => {
        onEmpty.push(resolve);
      });
    },
    dropped: () => dropped
  };
}
