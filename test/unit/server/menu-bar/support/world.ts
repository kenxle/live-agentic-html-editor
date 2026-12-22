/*
 * read-when: Writing a menu bar test that needs a state folder, a home, a clone and an installed icon.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { installApp } from "../../../../../src/server/menu-bar/app.ts";
import type { AppOptions } from "../../../../../src/server/menu-bar/app.ts";
import type { BuildOptions } from "../../../../../src/server/menu-bar/build.ts";
import { writeInstall } from "../../../../../src/server/system/install-record.ts";
import type { JsonObject } from "../../../../../src/contract/json-object.ts";
import { fakeMac, writeMenubarSources } from "./fake-mac.ts";
import type { FakeMac } from "./fake-mac.ts";

export const LABEL: string = "lahe-test-menubar-" + String(process.pid);

export interface World {
  readonly root: string;
  readonly home: string;
  readonly dir: string;
  readonly clone: string;
  readonly record: JsonObject;
}

export function world(t: TestContext): World {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-menubar-")));
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  const home = path.join(root, "home");
  const dir = path.join(root, "state");
  const clone = path.join(root, "clone");
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(dir, { recursive: true });
  writeMenubarSources(clone, "// version one\n");
  const record: JsonObject = {
    system: "macos",
    label: "lahe-test",
    port: 47999,
    clone,
    state_dir: dir,
    installed_at: "2026-10-12T00:00:00.000Z"
  };
  writeInstall(dir, record);
  return { root, home, dir, clone, record };
}

export function options(w: World, mac: FakeMac): AppOptions & Omit<BuildOptions, "clone"> {
  return {
    stateDir: w.dir,
    home: w.home,
    uid: 501,
    label: LABEL,
    runner: mac.runner,
    arch: "arm64",
    wait: () => Promise.resolve()
  };
}

export async function withIcon(t: TestContext): Promise<{ readonly w: World; readonly mac: FakeMac }> {
  const w = world(t);
  const mac = fakeMac();
  assert.equal((await installApp({ ...options(w, mac), clone: w.clone })).ok, true);
  mac.calls.length = 0;
  return { w, mac };
}

export function plistPath(w: World): string {
  return path.join(w.home, "Library", "LaunchAgents", LABEL + ".plist");
}
