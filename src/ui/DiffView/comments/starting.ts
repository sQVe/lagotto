import { blockKey } from '../layout/reviewLayout.ts';
import type { MountedBlocks } from '../mounted.ts';
import type { Pressing } from '../partMarks/pressing.ts';
import type { Asked, commentSubjects } from './about.ts';
import type { Comments } from './comments.ts';

interface Context {
  readonly mounted: MountedBlocks;
  readonly comments: Pick<Comments, 'add'>;
  readonly subjects: Pick<
    ReturnType<typeof commentSubjects>,
    'aboutAgain' | 'aboutHere' | 'pageOf'
  >;
  readonly once: Pressing['once'];
  readonly clearSelection: () => void;
  /** Whether another version of the review is on screen, or a newer one takes over. */
  readonly isHeldBack: () => boolean;
  /** Leaves the comment to the version that shows next. */
  readonly putOff: () => void;
  /** Scrolls there and draws it. */
  readonly goTo: (top: number) => void;
}

/** Starts a comment on the lines asked for, or on what is selected, or on the current change. */
export const starting =
  ({
    mounted,
    comments,
    subjects,
    once,
    clearSelection,
    isHeldBack,
    putOff,
    goTo,
  }: Context): ((asked?: Asked) => void) =>
  (asked) => {
    if (isHeldBack()) {
      putOff();

      return;
    }

    once(async (isHere) => {
      const about = asked ? subjects.aboutAgain(asked) : await subjects.aboutHere();
      const page = about && (await subjects.pageOf(about));

      if (!page || !isHere()) {
        return;
      }

      clearSelection();

      if (!mounted.has(blockKey(page))) {
        goTo(page.top);
      }

      comments.add(about.index, about.covered);
    });
  };
