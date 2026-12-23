/*
 * read-when: Changing the words of the menu, the PDF button, Mark as done or the pill.
 */

export const PRESENT: {
  readonly ACTION: "present";
  readonly KEYS: "Cmd-Shift-X";
  readonly LABEL: string;
  readonly MENU_LABEL: string;
} = {
  ACTION: "present",
  KEYS: "Cmd-Shift-X",
  LABEL: "Hide for presenting",
  MENU_LABEL: "Hide chat bar for presenting (Cmd-Shift-X)"
};

export const PDF: {
  readonly ACTION: "pdf";
  readonly TITLE: string;
  readonly ITEM: string;
  readonly REQUEST: string;
} = {
  ACTION: "pdf",
  TITLE: "Ask the agent for a PDF",
  ITEM: "Save as PDF",
  REQUEST: "Make a PDF of this page."
};

export const MARK_DONE: {
  readonly ACTION: "done";
  readonly LABEL: string;
  readonly TIP: string;
  readonly CLOSED_CHIP: string;
} = {
  ACTION: "done",
  LABEL: "Mark as done",
  TIP: "Mark this thread as done without waiting for the agent",
  CLOSED_CHIP: "Done"
};

export const PILL_TITLE = "Open the review panel (Cmd-Shift-1)";
