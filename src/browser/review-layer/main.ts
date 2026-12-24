/*
 * read-when: Lahe does not start, or `window.LAHE` lacks something.
 */

import { boot, booted, skipped } from "./boot/boot.ts";
import { VERSION } from "./boot/build-version.ts";
import { SKIPPED_FRAMED, frameDecision, isFramed } from "./boot/frame-rule.ts";
import { takeTurn } from "./boot/one-copy.ts";
import { isPublished } from "./boot/public-handle.ts";
import type { Handle, NotBooted } from "./boot/public-handle.ts";
import { readScriptConfig, resolveConfig } from "./boot/script-config.ts";
import type { BootOptions, TagReader } from "./boot/script-config.ts";

interface Layer {
  readonly VERSION: string;
  readonly boot: (options?: BootOptions) => Handle | NotBooted;
  readonly booted: () => Handle | null;
  readonly skipped: ReturnType<typeof skipped>;
  readonly SKIPPED_FRAMED: typeof SKIPPED_FRAMED;
  readonly isFramed: typeof isFramed;
  readonly frameDecision: typeof frameDecision;
  readonly readScriptConfig: typeof readScriptConfig;
  readonly resolveConfig: typeof resolveConfig;
}

const STARTING = "__laheStarting";

let ownScript: TagReader | null = null;

const layer: Layer = {
  VERSION,
  boot: (options) => boot({ ...options, script: options?.script ?? ownScript }),
  booted,
  get skipped() {
    return skipped();
  },
  SKIPPED_FRAMED,
  isFramed,
  frameDecision,
  readScriptConfig,
  resolveConfig
};

takeTurn(
  {
    isBooted: () => isPublished(window),
    isStarting: () => Reflect.get(window, STARTING) === true,
    setStarting: (starting) => {
      Reflect.set(window, STARTING, starting);
    }
  },
  document,
  {
    publish: () => {
      ownScript = document.currentScript;
      const names: unknown = Reflect.get(window, "LAHE");
      const kept = typeof names === "object" && names !== null ? names : {};
      Reflect.set(window, "LAHE", Object.assign(kept, { version: VERSION, layer }));
    },
    start: () => {
      if (readScriptConfig(document, ownScript).review) boot({ script: ownScript });
    }
  }
);
