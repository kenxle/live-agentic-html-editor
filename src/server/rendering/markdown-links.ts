/*
 * read-when: Changing how local links in rendered Markdown are translated, or when such a link is broken or refused.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { homeRoot, isPage, isSecretPath, isWithin, mountableDir } from "../sites/home-boundary.ts";

export const FILE_LIMIT = 256;

const ALLOWED_SCHEMES: readonly string[] = ["http", "https", "mailto", "tel"];

export type InertReason = "missing" | "not-a-file" | "outside-home" | "secret" | "no-follow" | "too-many";
export type LinkVerdict =
  | { readonly kind: "blocked"; readonly scheme: string }
  | { readonly kind: "external" }
  | { readonly kind: "anchor" }
  | { readonly kind: "relative" }
  | { readonly kind: "inert"; readonly target: string; readonly reason: InertReason }
  | { readonly kind: "translate"; readonly url: string; readonly dir: string; readonly target: string };

export interface Mount {
  readonly prefix: string;
  readonly dir: string;
}

export interface RegistryOptions {
  readonly mounts?: Readonly<Record<string, string>> | undefined;
  readonly follow?: boolean | undefined;
  readonly inMount?: boolean | undefined;
}

export interface LinkRegistry {
  readonly mounts: Readonly<Record<string, string>>;
  readonly added: readonly Mount[];
  readonly linked: readonly string[];
  readonly past: number;
  readonly decide: (href: string, sourceDir: string) => LinkVerdict;
}

type Mounted =
  | { readonly ok: true; readonly url: string }
  | { readonly ok: false; readonly reason: "no-follow" | "too-many" };

export function mountPrefix(dir: string): string {
  return "/.lahe-source/" + crypto.createHash("sha256").update(path.resolve(dir)).digest("hex").slice(0, 16) + "/";
}

function decodePath(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function withoutLeadingControls(value: string): string {
  let start = 0;
  while (start < value.length && value.charCodeAt(start) <= 0x20) start += 1;
  return value.slice(start);
}

function blockedScheme(href: string): string | null {
  const cleaned = withoutLeadingControls(href.replace(/[\t\n\r]/g, ""));
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(cleaned)?.[1]?.toLowerCase();
  return scheme === undefined || ALLOWED_SCHEMES.includes(scheme) ? null : scheme;
}

function isExternal(href: string): boolean {
  return href === "" || href.startsWith("//") || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(href);
}

export function createRegistry(options: RegistryOptions = {}): LinkRegistry {
  const follow = options.follow !== false;
  const inMount = options.inMount === true;
  const mounts = new Map<string, string>(Object.entries(options.mounts ?? {}));
  const deepestFirst = (): string[] =>
    [...mounts.keys()].sort((a, b) => (mounts.get(b)?.length ?? 0) - (mounts.get(a)?.length ?? 0));
  let order = deepestFirst();
  const named = new Set<string>();
  const refused = new Set<string>();
  const added: Mount[] = [];
  const linked: string[] = [];
  const noted = new Set<string>();
  const verdicts = new Map<string, LinkVerdict>();
  const realRoots = new Map<string, string | null>();
  let home: string | null = null;
  let past = 0;

  const homeDir = (): string => {
    home ??= homeRoot();
    return home;
  };

  const name = (target: string): boolean => {
    if (named.has(target)) return true;
    if (refused.has(target)) return false;
    if (named.size >= FILE_LIMIT) {
      past += 1;
      refused.add(target);
      return false;
    }
    named.add(target);
    return true;
  };

  const note = (target: string): void => {
    if (noted.has(target) || !isPage(target)) return;
    noted.add(target);
    linked.push(target);
  };

  const coveringMount = (dir: string): { readonly key: string; readonly url: string } | null => {
    const asked = path.resolve(dir);
    for (const key of order) {
      const held = mounts.get(key);
      if (held === undefined) continue;
      const base = path.resolve(held);
      if (!isWithin(asked, base)) continue;
      const relative = path.relative(base, asked);
      const below = relative === "" ? "" : relative.split(path.sep).map(encodeURIComponent).join("/") + "/";
      return { key, url: key + below };
    }
    return null;
  };

  const add = (dir: string, from: string, target: string): Mounted => {
    const prefix = mountPrefix(dir);
    const found = mounts.has(prefix) ? { key: prefix, url: prefix } : coveringMount(dir);
    const held = found === null ? undefined : mounts.get(found.key);
    const own = held !== undefined && isWithin(path.resolve(from), path.resolve(held));
    if (!follow && !own) return { ok: false, reason: "no-follow" };
    if (!name(target)) return { ok: false, reason: "too-many" };
    if (found === null) {
      mounts.set(prefix, dir);
      order = deepestFirst();
      added.push({ prefix, dir });
    }
    return { ok: true, url: found === null ? prefix : found.url };
  };

  const realRoot = (root: string): string | null => {
    let real = realRoots.get(root);
    if (real === undefined) {
      try {
        real = fs.realpathSync.native(root);
      } catch {
        real = null;
      }
      realRoots.set(root, real);
    }
    return real;
  };

  const noteRelative = (candidate: string, root: string): boolean => {
    let real: string;
    try {
      real = fs.realpathSync.native(candidate);
    } catch {
      return true;
    }
    const base = realRoot(root);
    if (base === null || !isWithin(real, base)) return true;
    try {
      if (!fs.statSync(real).isFile()) return true;
    } catch {
      return true;
    }
    if (isSecretPath(real, homeDir())) return true;
    if (inMount && !name(real)) return false;
    note(real);
    return true;
  };

  const resolved = (candidate: string, root: string): LinkVerdict => {
    const inert = (reason: InertReason): LinkVerdict => ({ kind: "inert", target: candidate, reason });
    let real: string;
    let stat: fs.Stats;
    try {
      real = fs.realpathSync.native(candidate);
      stat = fs.statSync(real);
    } catch {
      return inert("missing");
    }
    if (!stat.isFile()) return inert("not-a-file");
    if (!isWithin(real, homeDir())) return inert("outside-home");
    if (isSecretPath(real, homeDir())) return inert("secret");
    const dir = path.dirname(real);
    if (!mountableDir(dir, homeDir())) return inert("outside-home");
    const mounted = add(dir, root, real);
    if (!mounted.ok) return inert(mounted.reason);
    note(real);
    return { kind: "translate", url: mounted.url + encodeURIComponent(path.basename(real)), dir, target: real };
  };

  const once = (key: string, judge: () => LinkVerdict): LinkVerdict => {
    const held = verdicts.get(key);
    if (held !== undefined) return held;
    const verdict = judge();
    verdicts.set(key, verdict);
    return verdict;
  };

  const decide = (href: string, sourceDir: string): LinkVerdict => {
    const scheme = blockedScheme(href);
    if (scheme !== null) return { kind: "blocked", scheme };
    if (isExternal(href)) return { kind: "external" };
    const cut = href.search(/[?#]/);
    const pathPart = cut === -1 ? href : href.slice(0, cut);
    if (pathPart === "") return { kind: "anchor" };
    const decoded = decodePath(pathPart);
    const root = path.resolve(sourceDir);
    const absolute = path.isAbsolute(decoded);
    const candidate = absolute ? path.resolve(decoded) : path.resolve(root, decoded);
    if (!absolute && isWithin(candidate, root)) {
      return once("own\0" + root + "\0" + candidate, () =>
        noteRelative(candidate, root) ? { kind: "relative" } : { kind: "inert", target: candidate, reason: "too-many" }
      );
    }
    const verdict = once("out\0" + root + "\0" + candidate, () => resolved(candidate, root));
    if (verdict.kind !== "translate" || cut === -1) return verdict;
    return { ...verdict, url: verdict.url + href.slice(cut) };
  };

  return {
    get mounts() {
      return Object.fromEntries(mounts);
    },
    added,
    linked,
    get past() {
      return past;
    },
    decide
  };
}

export function classify(href: unknown, sourceDir: string, registry: LinkRegistry): LinkVerdict {
  return registry.decide(typeof href === "string" ? href : "", sourceDir);
}
