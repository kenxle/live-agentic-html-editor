/*
 * read-when: Changing how install counts the people with an account on this computer.
 */

import childProcess from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const FIRST_MAC_ACCOUNT = 501;
const FIRST_LINUX_ACCOUNT = 1000;
const NOBODY = 65534;
const NO_LOGIN_SHELL = /(nologin|false)$/;
const SHARED_FOLDERS: readonly string[] = ["Public", "Default", "Default User", "All Users", "desktop.ini"];

export function accountsFromDscl(text: string): readonly string[] {
  return text.split("\n").flatMap((line) => {
    const [name, uid, ...more] = line.trim().split(/\s+/);
    const isPerson = name !== undefined && !name.startsWith("_") && Number(uid) >= FIRST_MAC_ACCOUNT;
    return isPerson && more.length === 0 ? [name] : [];
  });
}

export function accountsFromPasswd(text: string): readonly string[] {
  return text.split("\n").flatMap((line) => {
    const [name, , id, , , , shell] = line.split(":");
    const uid = Number(id);
    const isPerson = uid >= FIRST_LINUX_ACCOUNT && uid < NOBODY;
    return name !== undefined && isPerson && shell !== undefined && !NO_LOGIN_SHELL.test(shell) ? [name] : [];
  });
}

export function accountsFromUsersFolder(names: readonly string[]): readonly string[] {
  return names.filter((name) => !SHARED_FOLDERS.includes(name));
}

export function accountsHere(platform: string): readonly string[] {
  try {
    switch (platform) {
      case "darwin":
        return accountsFromDscl(childProcess.execFileSync("dscl", [".", "-list", "/Users", "UniqueID"], { encoding: "utf8" }));
      case "linux":
        return accountsFromPasswd(fs.readFileSync("/etc/passwd", "utf8"));
      case "win32":
        return accountsFromUsersFolder(fs.readdirSync(path.join(process.env["SystemDrive"] ?? "C:", "\\Users")));
      default:
        return [];
    }
  } catch {
    return [];
  }
}
