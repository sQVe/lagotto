/** Knows when long lines have to wrap at another place. */
export interface TextWidth {
  readonly isSame: () => boolean;
  /** Takes in the width there is now. Says whether it is another one. */
  readonly renew: () => boolean;
}

/**
 * What decides where long lines wrap: the room for text, and how wide the text is, which changes
 * when a font loads late. A part of a pixel can move a word to the next row, so whole pixels are not
 * enough.
 */
export const textWidth = (parts: readonly Element[]): TextWidth => {
  const measure = () => parts.map((part) => part.getBoundingClientRect().width).join(' ');
  let width = measure();

  return {
    isSame: () => measure() === width,
    renew(): boolean {
      const next = measure();
      const isOther = next !== width;

      width = next;

      return isOther;
    },
  };
};
