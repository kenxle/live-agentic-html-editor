/*
 * read-when: Adding or renaming a mark Lahe draws on the reviewed page.
 */

export const NAME: {
  readonly COMMENT: "lahe-comment";
  readonly ACTIVE: "lahe-comment-active";
  readonly EMPHASIS: "lahe-emphasis";
  readonly CHANGED: "lahe-changed";
  readonly CHANGED_FADING: "lahe-changed-fading";
  readonly CHANGED_FAINT: "lahe-changed-faint";
  readonly PROBABLE: "lahe-comment-probable";
} = {
  COMMENT: "lahe-comment",
  ACTIVE: "lahe-comment-active",
  EMPHASIS: "lahe-emphasis",
  CHANGED: "lahe-changed",
  CHANGED_FADING: "lahe-changed-fading",
  CHANGED_FAINT: "lahe-changed-faint",
  PROBABLE: "lahe-comment-probable"
};
export type HighlightName = (typeof NAME)[keyof typeof NAME];
