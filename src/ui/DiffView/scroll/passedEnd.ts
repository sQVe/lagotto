interface Place {
  /** How far the diff is scrolled, and how far it can be. */
  readonly top: number;
  readonly maximum: number;
  readonly headers: readonly { readonly index: number; readonly top: number }[];
}

/**
 * Tells which files were on screen at the end of the diff, once the reader leaves it. The end has no
 * room to bring each of them to the top.
 */
export const passedEnd = (report: (files: readonly number[]) => void): ((place: Place) => void) => {
  let seen: { readonly files: readonly number[]; readonly top: number } | undefined;

  return ({ top, maximum, headers }) => {
    if (maximum > 0 && top >= maximum - 1) {
      const onScreen = headers.filter((header) => header.top >= top);

      seen = { files: onScreen.map(({ index }) => index), top };
    } else if (seen && top < seen.top - 1) {
      // Opening a file moves the end away too, but not the reader.
      report(seen.files);
      seen = undefined;
    }
  };
};
