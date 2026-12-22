/*
 * read-when: Changing src/server/sites/name-server.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import dgram from "node:dgram";
import { test } from "node:test";
import {
  createNameServer,
  ENDING,
  isLaheName,
  RCODE,
  respond,
  TYPE
} from "../../../../src/server/sites/name-server.ts";

interface QueryOptions {
  readonly id?: number;
  readonly flags?: number;
  readonly qdcount?: number;
  readonly qclass?: number;
}

function query(name: string, type: number, options: QueryOptions = {}): Buffer {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(options.id ?? 0x1234, 0);
  header.writeUInt16BE(options.flags ?? 0x0100, 2);
  header.writeUInt16BE(options.qdcount ?? 1, 4);
  const labels = name
    .split(".")
    .filter((label) => label !== "")
    .flatMap((label) => [Buffer.from([label.length]), Buffer.from(label, "ascii")]);
  const tail = Buffer.alloc(4);
  tail.writeUInt16BE(type, 0);
  tail.writeUInt16BE(options.qclass ?? 1, 2);
  return Buffer.concat([header, ...labels, Buffer.from([0]), tail]);
}

function replyTo(packet: Buffer): Buffer {
  const reply = respond(packet);
  assert.ok(reply !== null, "a reply");
  return reply;
}

function rcode(packet: Buffer): number {
  return packet.readUInt16BE(2) & 0x0f;
}

interface Answer {
  readonly type: number;
  readonly qclass: number;
  readonly ttl: number;
  readonly data: readonly number[];
}

function answers(packet: Buffer, questionLength: number): Answer[] {
  const out: Answer[] = [];
  let at = 12 + questionLength;
  for (let i = 0; i < packet.readUInt16BE(6); i += 1) {
    assert.equal(packet.readUInt16BE(at), 0xc00c, "the name points at the question");
    at += 2;
    const length = packet.readUInt16BE(at + 8);
    out.push({
      type: packet.readUInt16BE(at),
      qclass: packet.readUInt16BE(at + 2),
      ttl: packet.readUInt32BE(at + 4),
      data: [...packet.subarray(at + 10, at + 10 + length)]
    });
    at += 10 + length;
  }
  return out;
}

function send(port: number, packet: Buffer): Promise<void> {
  return new Promise((resolve) => {
    const socket = dgram.createSocket("udp4");
    socket.send(packet, port, "127.0.0.1", () => {
      socket.close();
      resolve();
    });
  });
}

function ask(port: number, packet: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket("udp4");
    socket.once("error", reject);
    socket.once("message", (message) => {
      socket.close();
      resolve(message);
    });
    socket.send(packet, port, "127.0.0.1");
  });
}

test("the ending, the record types and the answer codes", () => {
  assert.equal(ENDING, "lahe");
  assert.deepEqual(TYPE, { A: 1, AAAA: 28 });
  assert.deepEqual(RCODE, { NOERROR: 0, REFUSED: 5 });
});

test("a Lahe name is one label or more, then lahe", () => {
  for (const name of ["a.lahe", "docs.ongoing.lahe"]) assert.equal(isLaheName(name), true, name);
  for (const name of ["lahe", "a..lahe", ".lahe", "a.lahe.", "a.LAHE", "evil-lahe", ""]) {
    assert.equal(isLaheName(name), false, name);
  }
});

test("an A query under .lahe gets 127.0.0.1 for five seconds, authoritative, same id and question", () => {
  const q = query("docs.ongoing.lahe", TYPE.A);
  const r = replyTo(q);
  assert.equal(r.readUInt16BE(0), 0x1234);
  assert.equal(r.readUInt16BE(2), 0x8000 | 0x0400 | 0x0100, "a response, authoritative, RD echoed, no RA, no error");
  assert.deepEqual(r.subarray(12, q.length), q.subarray(12), "the question is echoed");
  assert.deepEqual(answers(r, q.length - 12), [{ type: TYPE.A, qclass: 1, ttl: 5, data: [127, 0, 0, 1] }]);
  assert.equal(replyTo(query("a.lahe", TYPE.A, { flags: 0 })).readUInt16BE(2), 0x8400, "no RD asked, none echoed");
});

test("an AAAA query under .lahe gets ::1, and names are matched without regard to case", () => {
  const q = query("Docs.LAHE", TYPE.AAAA);
  assert.deepEqual(answers(replyTo(q), q.length - 12), [
    { type: TYPE.AAAA, qclass: 1, ttl: 5, data: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1] }
  ]);
});

test("another record type under .lahe is a name with no such record: no error, no answer", () => {
  const r = replyTo(query("a.lahe", 16));
  assert.equal(rcode(r), 0);
  assert.equal(r.readUInt16BE(6), 0);
});

test("names outside .lahe, the bare ending, and other classes are refused", () => {
  for (const name of ["example.com", "lahe.example.com", "a.lahe.localhost", "lahe", "evil-lahe"]) {
    const r = replyTo(query(name, TYPE.A));
    assert.equal(rcode(r), RCODE.REFUSED, name);
    assert.equal(r.readUInt16BE(6), 0, name + " gets no answer");
  }
  assert.equal(rcode(replyTo(query("a.lahe", TYPE.A, { qclass: 3 }))), RCODE.REFUSED);
});

test("malformed packets get no answer at all", () => {
  const good = query("a.lahe", TYPE.A);
  const longName = Array.from({ length: 5 }, () => "a".repeat(63)).join(".") + ".lahe";
  const cases: Readonly<Record<string, Buffer>> = {
    empty: Buffer.alloc(0),
    "short header": good.subarray(0, 11),
    "a response, not a query": query("a.lahe", 1, { flags: 0x8100 }),
    "not a standard query": query("a.lahe", 1, { flags: 0x0900 }),
    "two questions": query("a.lahe", 1, { qdcount: 2 }),
    "no question": query("a.lahe", 1, { qdcount: 0 }),
    "cut off in the name": good.subarray(0, 15),
    "cut off before the type": good.subarray(0, good.length - 3),
    "a compression pointer in the name": Buffer.concat([good.subarray(0, 12), Buffer.from([0xc0, 0x0c, 0, 1, 0, 1])]),
    "a label longer than 63": Buffer.concat([
      good.subarray(0, 12),
      Buffer.from([64]),
      Buffer.alloc(64, 97),
      Buffer.from([0, 0, 1, 0, 1])
    ]),
    "a name longer than 255": query(longName, 1)
  };
  for (const [what, packet] of Object.entries(cases)) {
    assert.equal(respond(packet), null, what);
  }
});

test("the server answers over UDP, reports each name it is asked, and survives garbage", async (t) => {
  const seen: string[] = [];
  const server = createNameServer({
    port: 0,
    onQuery: (name) => {
      seen.push(name);
      throw new Error("a caller's bug");
    }
  });
  assert.equal(server.port(), null);
  await server.start();
  t.after(() => server.close());
  const port = server.port();
  assert.ok(port !== null && port > 0);

  await send(port, Buffer.from([1, 2, 3]));
  const q = query("V0123abcd.lahe", TYPE.A);
  const r = await ask(port, q);
  assert.deepEqual(answers(r, q.length - 12)[0]?.data, [127, 0, 0, 1]);
  assert.deepEqual(seen, ["v0123abcd.lahe"], "the name, lowercased; the garbage was never a query");

  await server.close();
  assert.equal(server.port(), null);
  await server.close();
});

test("a bind that fails rejects, and a socket error after start is logged and survived", async (t) => {
  const lines: string[] = [];
  const spy = t.mock.method(dgram, "createSocket");
  const server = createNameServer({
    log: (line) => {
      lines.push(line);
      throw new Error("a log that cannot be written");
    }
  });
  await server.start();
  t.after(() => server.close());
  const port = server.port();
  assert.ok(port !== null);

  const second = createNameServer({ port });
  await assert.rejects(second.start(), /EADDRINUSE/);
  await second.close();

  const socket: unknown = spy.mock.calls[0]?.result;
  assert.ok(socket instanceof dgram.Socket);
  socket.emit("error", new Error("the network went away"));
  assert.deepEqual(lines, ["name server error: the network went away"]);
  const q = query("a.lahe", TYPE.A);
  assert.equal(rcode(await ask(port, q)), 0);
});
