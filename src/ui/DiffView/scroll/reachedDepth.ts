interface View {
  /** How far the review is scrolled, and how far it can be. */
  readonly top: number;
  readonly maximum: number;
  readonly height: number;
}

/**
 * How far below the top of the screen the reader has got. That is 0 until the last screen of the
 * review. There it moves down to the bottom, because the files there cannot reach the top.
 */
export const reachedDepth = ({ top, maximum, height }: View): number => {
  const lastPart = Math.min(height, maximum);
  const left = Math.max(0, maximum - top);

  return left < lastPart ? height * (1 - left / lastPart) : 0;
};
