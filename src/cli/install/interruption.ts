/*
 * read-when: Changing what happens when a person stops lahe install half way with Ctrl-C, or closes the window.
 */

const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

export interface Interruption {
  happened(): Promise<boolean>;
  end(): void;
}

function nothing(): void {
  return;
}

export function watchForInterruption(onFirst: () => void): Interruption {
  let isStopped = false;
  const stop = (): void => {
    if (isStopped) return;
    isStopped = true;
    onFirst();
  };
  const outputs = [process.stdout, process.stderr];
  for (const signal of SIGNALS) process.on(signal, stop);
  for (const output of outputs) output.on("error", nothing);
  return {
    async happened() {
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
      return isStopped;
    },
    end() {
      for (const signal of SIGNALS) process.off(signal, stop);
      for (const output of outputs) output.off("error", nothing);
    }
  };
}
