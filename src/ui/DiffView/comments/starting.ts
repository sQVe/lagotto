import { blockKey } from '../layout/reviewLayout.ts';
import type { FileEntry } from '../layout/reviewLayout.ts';
import type { MountedBlocks } from '../mounted.ts';
import type { Pressing } from '../partMarks/pressing.ts';
import type { Asked, commentSubjects } from './about.ts';
import type { Comments } from './comments.ts';
import { aboutDeleted } from './lines.ts';

interface Context {
  readonly mounted: MountedBlocks;
  readonly comments: Pick<Comments, 'add'>;
  readonly subjects: Pick<
    ReturnType<typeof commentSubjects>,
    'aboutAgain' | 'aboutHere' | 'pageOf'
  >;
  readonly once: Pressing['once'];
  readonly fallback?: () => void;
  readonly clearSelection: () => void;
  /** Whether another version of the review is on screen, or a newer one takes over. */
  readonly isHeldBack: () => boolean;
  /** Leaves the comment to the version that shows next. */
  readonly putOff: () => void;
  /** Scrolls there and draws it. */
  readonly goTo: (top: number) => void;
}

interface Actions extends Context {
  readonly subjects: Context['subjects'] & Pick<ReturnType<typeof commentSubjects>, 'aboutPlaces'>;
  readonly report: {
    /** Says what to copy with its place, which can be nothing. */
    readonly placed: (asked: readonly Asked[]) => void;
    readonly copying: (step: 'failed') => void;
  };
  readonly files: readonly FileEntry[];
  readonly starts: () => ReadonlyMap<number, number>;
  readonly spot: {
    readonly current: number;
    readonly chosen: { readonly index: number } | undefined;
    readonly stopSettling: () => void;
  };
  readonly selected: () => readonly unknown[];
  readonly visit: (index: number) => void;
  readonly comments: Pick<Comments, 'add' | 'fileBox'>;
  readonly putOff: (index?: number) => void;
}

/** Starts a comment on the lines asked for, or on what is selected, or on the current change. */
export const starting =
  ({
    mounted,
    comments,
    subjects,
    once,
    fallback,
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

      if (!about && !asked && isHere()) {
        fallback?.();

        return;
      }

      const page = about && (await subjects.pageOf(about));

      if (!page || !isHere()) {
        return;
      }

      clearSelection();

      if (!mounted.has(blockKey(page))) {
        goTo(page.top);
      }

      const isDeleted = page.file.kind === 'deleted';
      const covered = isDeleted ? aboutDeleted(about.covered) : about.covered;

      comments.add(about.index, covered);
    });
  };

export const fileAnnotations = (): {
  readonly current: () => ReadonlyMap<number, readonly HTMLElement[]>;
  readonly place: (comments: Comments, showFiles: () => void, draw: () => void) => void;
} => {
  let boxes: ReadonlyMap<number, readonly HTMLElement[]> = new Map();

  return {
    current: () => boxes,
    place(comments: Comments, showFiles: () => void, draw: () => void) {
      const next = comments.fileBoxes();

      const same =
        next.size === boxes.size &&
        Array.from(next).every(([index, elements]) => {
          const previous = boxes.get(index);

          return (
            previous?.length === elements.length &&
            elements.every((box, at) => previous[at] === box)
          );
        });

      if (!same) {
        boxes = next;

        comments.keepFocus(() => {
          showFiles();
          draw();
        });
      }
    },
  };
};

export const startComments = (
  context: Actions,
): {
  readonly comment: ReturnType<typeof starting>;
  readonly copyPlace: () => void;
  readonly fallbackFile: () => number | undefined;
  readonly showNote: (index: number, id: string) => void;
  readonly fileComment: (index: number) => void;
} => {
  const { comments, spot, starts, selected, files, visit, isHeldBack, putOff } = context;
  const { once, subjects, report } = context;

  const fallbackFile = () => {
    const index = spot.chosen?.index ?? spot.current;
    const available = starts().has(index) && files[index]?.unchanged !== true;

    return selected().length === 0 && available ? index : undefined;
  };

  return {
    comment: starting({
      ...context,
      fallback: () => {
        const index = fallbackFile();

        if (index !== undefined) {
          comments.add(index);
        }
      },
    }),
    copyPlace() {
      // The reader still sees the version before, and this one can have other lines.
      if (isHeldBack()) {
        report.copying('failed');

        return;
      }

      once(async (isHere) => {
        const about = await subjects.aboutPlaces().catch(() => undefined);

        if (!isHere()) {
          return;
        }

        if (!about) {
          report.copying('failed');

          return;
        }

        const places = about.map(({ index, covered }) => ({
          index,
          covered: files[index]?.kind === 'deleted' ? aboutDeleted(covered) : covered,
        }));

        report.placed(places);
      });
    },
    fallbackFile,
    showNote(index: number, id: string) {
      visit(index);

      // A distant comment may wrap once mounted. Let the review measure its block first.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (spot.chosen?.index === index) {
            spot.stopSettling();
            comments.fileBox(id)?.scrollIntoView({ block: 'nearest' });
          }
        });
      });
    },
    fileComment(index: number) {
      if (isHeldBack()) {
        putOff(index);

        return;
      }

      if (starts().has(index) && files[index]?.unchanged !== true) {
        visit(index);
        comments.add(index);
      }
    },
  };
};
