/*
 * read-when: Changing the two test settings that point the address checks at another port or name server, or when they are honored.
 */

import crypto from "node:crypto";
import dgram from "node:dgram";
import dns from "node:dns";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const CHECK_LIMIT_MS: number = 15 * 1000;

export type Lookup = (name: string) => Promise<{ readonly address: string }>;

export interface EnvSeams {
  readonly forwardPort?: number;
  readonly lookup?: Lookup;
  readonly ignored: readonly string[];
}

function realOrSame(target: string): string {
  try {
    return fs.realpathSync(target);
  } catch {
    return path.resolve(target);
  }
}

function underTemp(dir: string | undefined): boolean {
  if (dir === undefined || dir === "") return false;
  const real = realOrSame(dir);
  return [os.tmpdir(), realOrSame(os.tmpdir())].some((root) => real.startsWith(root.replace(/[\\/]+$/, "") + path.sep));
}

function questionFor(name: string): Buffer {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(crypto.randomBytes(2).readUInt16BE(0), 0);
  header.writeUInt16BE(0x0100, 2);
  header.writeUInt16BE(1, 4);
  const labels = name.split(".").flatMap((label) => [Buffer.from([label.length]), Buffer.from(label, "latin1")]);
  return Buffer.concat([header, ...labels, Buffer.from([0, 0, 1, 0, 1])]);
}

function directLookup(port: number): Lookup {
  const loopback = { address: "127.0.0.1", family: 4 };
  return (name) =>
    new Promise((resolve, reject) => {
      const socket = dgram.createSocket("udp4");
      const finish = (error: Error | null): void => {
        clearTimeout(timer);
        socket.removeAllListeners();
        socket.close();
        if (error !== null) reject(error);
        else resolve(loopback);
      };
      const timer = setTimeout(() => {
        finish(Object.assign(new Error("no answer from 127.0.0.1:" + String(port)), { code: dns.TIMEOUT }));
      }, CHECK_LIMIT_MS);
      socket.once("error", finish);
      socket.once("message", () => {
        finish(null);
      });
      socket.send(questionFor(name), port, "127.0.0.1");
    });
}

export function envSeams(env: Readonly<Record<string, string | undefined>>, stateDir: string | undefined): EnvSeams {
  const forward = Number(env["LAHE_FORWARD_CHECK_PORT"]);
  const forwardPort = Number.isInteger(forward) && forward > 0 && forward < 65536 ? forward : null;
  const direct = /^127\.0\.0\.1:(\d{1,5})$/.exec(env["LAHE_NAME_CHECK_SERVER"] ?? "");
  if (underTemp(stateDir)) {
    return {
      ignored: [],
      ...(forwardPort === null ? {} : { forwardPort }),
      ...(direct === null ? {} : { lookup: directLookup(Number(direct[1])) })
    };
  }
  return {
    ignored: [
      ...(forwardPort === null ? [] : ["LAHE_FORWARD_CHECK_PORT"]),
      ...(direct === null ? [] : ["LAHE_NAME_CHECK_SERVER"])
    ]
  };
}
