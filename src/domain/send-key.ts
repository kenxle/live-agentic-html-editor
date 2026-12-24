/*
 * read-when: Changing which key sends a comment, what the rail calls that key, or how an input method's Enter is told from a send.
 */

export const SEND_KEY = { ENTER: "enter", MOD_ENTER: "mod_enter" } as const;
export type SendKey = (typeof SEND_KEY)[keyof typeof SEND_KEY];

export interface Modifiers {
  readonly metaKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly shiftKey?: boolean;
  readonly altKey?: boolean;
}

interface SendKeyWords {
  readonly keys: string;
  readonly hint: string;
  readonly panelHint: string;
}

export const SEND_KEY_WORDS: { readonly [Key in SendKey]: SendKeyWords } = {
  enter: {
    keys: "Enter",
    hint: "Enter when done with this comment. Shift-Enter for a new line.",
    panelHint: "Send your comment. Shift-Enter for a new line."
  },
  mod_enter: {
    keys: "Cmd-Enter",
    hint: "Cmd-Enter when done with this comment.",
    panelHint: "Send your comment. Enter for a new line."
  }
};

export function normalizeSendKey(value: unknown): SendKey {
  return value === SEND_KEY.MOD_ENTER ? SEND_KEY.MOD_ENTER : SEND_KEY.ENTER;
}

export function sendKeyLabel(sendKey?: SendKey): string {
  return SEND_KEY_WORDS[normalizeSendKey(sendKey)].keys;
}

export function isPrimaryModifier(modifiers: Modifiers): boolean {
  return modifiers.metaKey === true || modifiers.ctrlKey === true;
}

export function isKey(key: string | undefined, letter: string): boolean {
  return key !== undefined && key.toLowerCase() === letter;
}

interface SendFacts {
  readonly key: string | undefined;
  readonly composing: boolean;
  readonly primary: boolean;
  readonly shift: boolean;
  readonly alt: boolean;
  readonly sendKey: unknown;
}

function isSend(facts: SendFacts): boolean {
  if (facts.key !== "Enter" || facts.composing) return false;
  if (facts.primary) return true;
  if (normalizeSendKey(facts.sendKey) !== SEND_KEY.ENTER) return false;
  return !facts.shift && !facts.alt;
}

export interface SendPressInput extends Modifiers {
  readonly key?: string;
  readonly isComposing?: boolean;
  readonly sendKey?: SendKey;
}

export function isSendPress(input: SendPressInput): boolean {
  return isSend({
    key: input.key,
    composing: input.isComposing === true,
    primary: isPrimaryModifier(input),
    shift: input.shiftKey === true,
    alt: input.altKey === true,
    sendKey: input.sendKey
  });
}

export interface KeyEventLike extends Modifiers {
  readonly key?: string;
  readonly isComposing?: boolean;
  readonly keyCode?: number;
}

const IME_KEY_CODE = 229;

export function isSendEvent(event: KeyEventLike, sendKey?: SendKey): boolean {
  return isSend({
    key: event.key,
    composing: event.isComposing === true || event.keyCode === IME_KEY_CODE,
    primary: isPrimaryModifier(event),
    shift: event.shiftKey === true,
    alt: event.altKey === true,
    sendKey
  });
}
