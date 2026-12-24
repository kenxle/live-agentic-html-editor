/*
 * read-when: Changing a word the editor shows.
 */

export const LABEL_EDITING = "Editing" as const;
export const HINT_FINISH = "Cmd-Enter or Esc to finish" as const;
export const HINT_EDIT_STATE = "Click + Write here to add text. Esc to finish." as const;
export const INSERT_LINE_LABEL = "+ Write here" as const;
export const DELETE_BLOCK_LABEL = "Delete block" as const;
export const DELETE_ITEM_LABEL = "Delete item" as const;
export const PLACEHOLDER = "Start writing" as const;
export const CEILING_WARN: string = "This edit is getting long. Press Esc to send it. Once the agent places it, you can keep writing.";
export const CEILING_FULL: string = "This edit is full. Press Esc to send it. Once the agent places it, you can keep writing.";
export const UNDO_ALREADY_TAKEN_BACK: string = "You already took this change back. The agent has been asked to remove it from the source.";
export const WORDS_SAID = 6 as const;
export const WRITING_AT_START = "Writing at the start of the page" as const;
export const SENT = "Sent to the agent" as const;

export function writingAfter(blockWords: string): string {
  return "Writing after: " + blockWords;
}
