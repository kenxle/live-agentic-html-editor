/*
 * read-when: Changing the helper's name server for .lahe addresses, or when a .lahe name does not resolve.
 */

import dgram from "node:dgram";

export const ENDING = "lahe";
export const TYPE = { A: 1, AAAA: 28 } as const;
export const RCODE = { NOERROR: 0, REFUSED: 5 } as const;

const CLASS_IN = 1;
const TTL_SECONDS = 5;
const HEADER_BYTES = 12;

export interface NameServerOptions {
  readonly port?: number;
  readonly onQuery?: (name: string) => void;
  readonly log?: (line: string) => void;
}

export interface NameServer {
  start(): Promise<void>;
  port(): number | null;
  close(): Promise<void>;
}

interface Question {
  readonly id: number;
  readonly recursionDesired: boolean;
  readonly name: string;
  readonly type: number;
  readonly qclass: number;
  readonly end: number;
}

function parseQuery(packet: Buffer): Question | null {
  if (packet.length < HEADER_BYTES) return null;
  const flags = packet.readUInt16BE(2);
  const isResponse = (flags & 0x8000) !== 0;
  const opcode = (flags >> 11) & 0x0f;
  if (isResponse || opcode !== 0 || packet.readUInt16BE(4) !== 1) return null;
  const labels: string[] = [];
  let at = HEADER_BYTES;
  let length = 0;
  for (;;) {
    if (at >= packet.length) return null;
    const size = packet.readUInt8(at);
    at += 1;
    if (size === 0) break;
    if (size > 63 || at + size > packet.length) return null;
    labels.push(packet.toString("latin1", at, at + size).toLowerCase());
    length += size + 1;
    if (length > 255) return null;
    at += size;
  }
  if (at + 4 > packet.length) return null;
  return {
    id: packet.readUInt16BE(0),
    recursionDesired: (flags & 0x0100) !== 0,
    name: labels.join("."),
    type: packet.readUInt16BE(at),
    qclass: packet.readUInt16BE(at + 2),
    end: at + 4
  };
}

export function isLaheName(name: string): boolean {
  const labels = name.split(".");
  return labels.length >= 2 && labels.at(-1) === ENDING && labels.every((label) => label !== "");
}

function answerRecord(type: number, data: Buffer): Buffer {
  const head = Buffer.alloc(12);
  head.writeUInt16BE(0xc00c, 0);
  head.writeUInt16BE(type, 2);
  head.writeUInt16BE(CLASS_IN, 4);
  head.writeUInt32BE(TTL_SECONDS, 6);
  head.writeUInt16BE(data.length, 10);
  return Buffer.concat([head, data]);
}

function addressFor(type: number): Buffer | null {
  if (type === TYPE.A) return Buffer.from([127, 0, 0, 1]);
  if (type === TYPE.AAAA) {
    const loopback = Buffer.alloc(16);
    loopback.writeUInt8(1, 15);
    return loopback;
  }
  return null;
}

function replyFor(packet: Buffer, question: Question): Buffer {
  const ours = question.qclass === CLASS_IN && isLaheName(question.name);
  const address = ours ? addressFor(question.type) : null;
  const answers = address === null ? [] : [answerRecord(question.type, address)];
  const header = Buffer.alloc(HEADER_BYTES);
  header.writeUInt16BE(question.id, 0);
  header.writeUInt16BE(
    0x8000 | 0x0400 | (question.recursionDesired ? 0x0100 : 0) | (ours ? RCODE.NOERROR : RCODE.REFUSED),
    2
  );
  header.writeUInt16BE(1, 4);
  header.writeUInt16BE(answers.length, 6);
  return Buffer.concat([header, packet.subarray(HEADER_BYTES, question.end), ...answers]);
}

export function respond(packet: Buffer): Buffer | null {
  const question = parseQuery(packet);
  return question === null ? null : replyFor(packet, question);
}

export function createNameServer(options: NameServerOptions): NameServer {
  let socket: dgram.Socket | null = null;

  function say(line: string): void {
    try {
      options.log?.(line);
    } catch {
      return;
    }
  }

  function report(name: string): void {
    try {
      options.onQuery?.(name);
    } catch {
      return;
    }
  }

  function answer(from: dgram.Socket, packet: Buffer, peer: dgram.RemoteInfo): void {
    const question = parseQuery(packet);
    if (question === null) return;
    report(question.name);
    from.send(replyFor(packet, question), peer.port, peer.address);
  }

  return {
    start: () =>
      new Promise((resolve, reject) => {
        const opened = dgram.createSocket("udp4");
        socket = opened;
        opened.once("error", reject);
        opened.on("message", (packet, peer) => {
          answer(opened, packet, peer);
        });
        opened.bind(options.port ?? 0, "127.0.0.1", () => {
          opened.removeListener("error", reject);
          opened.on("error", (error) => {
            say("name server error: " + error.message);
          });
          resolve();
        });
      }),
    port: () => {
      try {
        return socket === null ? null : socket.address().port;
      } catch {
        return null;
      }
    },
    close: () =>
      new Promise((resolve) => {
        const closing = socket;
        socket = null;
        if (closing === null) {
          resolve();
          return;
        }
        try {
          closing.close(() => {
            resolve();
          });
        } catch {
          resolve();
        }
      })
  };
}
