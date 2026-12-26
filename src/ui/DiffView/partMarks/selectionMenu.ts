/** What the right-click menu needs to know about a selection. */
interface SelectionMenu {
  /** Whether it has changed lines, and whether all of those are viewed. */
  readonly marked: 'none' | 'some' | 'viewed';
  /** Whether a comment can go under it. */
  readonly commentable: boolean;
  /** Whether it is on a name that can be looked up. */
  readonly named: boolean;
}

const states = ['none', 'some', 'viewed'] as const;

/** A menu gets one number from the element that it opens on. */
export const selectionIndex = ({ marked, commentable, named }: SelectionMenu): number =>
  states.indexOf(marked) + states.length * (Number(commentable) + 2 * Number(named));

export const selectionOf = (index: number): SelectionMenu => ({
  marked: states[index % states.length] ?? 'none',
  commentable: Math.floor(index / states.length) % 2 === 1,
  named: index >= 2 * states.length,
});
