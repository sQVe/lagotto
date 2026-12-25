interface Said {
  readonly load: { readonly step: 'none' | 'waiting' | 'reading' };
  /** What a screen reader was told last. */
  readonly reached: string;
}

const outOfDate = 'The review is out of date.';

/** A screen reader only tells what is new, so the same words need a difference that nobody sees. */
export const sayAgain = (words: string, said: string): string =>
  words === said ? words + '\u00A0' : words;

/** Says that the review is out of date, or takes that back, but not in place of other words. */
export const sayNews = (
  { load, reached }: Said,
  { isNew }: { readonly isNew: boolean },
): string => {
  if (load.step !== 'none') {
    return reached;
  }

  if (isNew) {
    return sayAgain(outOfDate, reached);
  }

  return reached.trimEnd() === outOfDate ? '' : reached;
};
