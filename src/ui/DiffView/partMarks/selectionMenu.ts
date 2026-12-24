/** What the right-click menu needs to know about a selection. */
interface SelectionMenu {
  /** Whether it has changed lines, and whether all of those are viewed. */
  readonly marked: 'none' | 'some' | 'viewed';
  /** Whether a comment can go under it. */
  readonly commentable: boolean;
}

const states = ['none', 'some', 'viewed'] as const;

/** A menu gets one number from the element that it opens on. */
export const selectionIndex = ({ marked, commentable }: SelectionMenu): number =>
  states.indexOf(marked) + (commentable ? states.length : 0);

export const selectionOf = (index: number): SelectionMenu => ({
  marked: states[index % states.length] ?? 'none',
  commentable: index >= states.length,
});
