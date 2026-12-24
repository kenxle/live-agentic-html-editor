/*
 * read-when: Something of Lahe is left on a page after it went away, or after a start that failed.
 */

type Stop = () => unknown;

export interface TakeDown {
  add: (stop: Stop) => void;
  addFirst: (stop: Stop) => void;
  run: () => readonly unknown[];
}

export function createTakeDown(): TakeDown {
  const parts: Stop[] = [];
  const goFirst: Stop[] = [];
  return {
    add: (stop) => {
      parts.push(stop);
    },
    addFirst: (stop) => {
      goFirst.push(stop);
    },
    run: () => {
      const errors: unknown[] = [];
      for (const stop of [...goFirst.splice(0).reverse(), ...parts.splice(0).reverse()]) {
        try {
          stop();
        } catch (error) {
          errors.push(error);
        }
      }
      return errors;
    }
  };
}
