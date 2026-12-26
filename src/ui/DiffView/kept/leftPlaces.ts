import type { KeptReview } from './kept.ts';

interface Left {
  readonly version: number;
  readonly path: string;
}

/** The files that were beside the diff in this version of the review, and where the reader was. */
const places = new Map<string, KeptReview>();
let latest: number | undefined;

export const leavePlace = ({ version, path }: Left, kept: KeptReview): void => {
  if (version !== latest) {
    places.clear();
    latest = version;
  }

  places.set(path, kept);
};

export const leftPlace = ({ version, path }: Left): KeptReview | undefined =>
  version === latest ? places.get(path) : undefined;

/** Calls back when the reader has scrolled. Once a pane is closed, nothing says where they were. */
export const watchPlace = (pane: HTMLElement, remember: () => void): (() => void) => {
  let frame = 0;

  // The pane takes in the new place after this event. The reader can close it before the end.
  const rememberSoon = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(remember);
  };

  pane.addEventListener('scroll', rememberSoon, { capture: true });
  pane.addEventListener('scrollend', remember, { capture: true });

  return () => {
    cancelAnimationFrame(frame);
    pane.removeEventListener('scroll', rememberSoon, { capture: true });
    pane.removeEventListener('scrollend', remember, { capture: true });
  };
};
