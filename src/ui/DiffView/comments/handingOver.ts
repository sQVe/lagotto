import { noFile } from '../../../core/review.ts';
import type { Box } from './box.ts';
import type { DiffComment as Comment } from './lines.ts';

interface Written {
  readonly comment: Comment;
  readonly box: Pick<Box, 'attaching' | 'field' | 'problem' | 'say'>;
}

/** Which diff the comments are in. */
export interface Drawn {
  /** The files of this version of the review. Another version has another list. */
  readonly files?: readonly unknown[] | undefined;
  /** Whether it is beside the main diff, which stays when this one closes. */
  readonly aside?: boolean | undefined;
}

interface Context extends Drawn {
  readonly find: (id: string) => Written | undefined;
  readonly start: (comment: Comment) => void;
  readonly changed: (comment: Comment) => void;
}

/** A comment that a diff leaves behind. */
interface Late extends Pick<Drawn, 'files'> {
  readonly comment: Comment;
  /** Whether the review never knew it. */
  readonly isNew: boolean;
  /** What went wrong with its files, or nothing. */
  readonly problem: string;
}

/** What goes on with a comment in the main diff. Two versions of that can be drawn at once. */
const takers = new Set<(late: Late) => void>();

/**
 * Goes on in the main diff with a comment whose own diff closes while files are on their way to it,
 * or before the review knows its text.
 */
export const handingOver = ({
  files,
  aside,
  find,
  start,
  changed,
}: Context): {
  /**
   * Closes the boxes, and calls `leave` once no file is on its way to them. Returns those that wait
   * for one.
   */
  readonly close: <Entry extends Written>(
    entries: ReadonlyMap<string, Entry>,
    known: ReadonlyMap<string, string>,
    leave: () => void,
  ) => Map<string, Entry>;
} => {
  const take = ({ comment, files: own, isNew, problem }: Late) => {
    const { id } = comment;

    // The reader can have deleted one that the review knew.
    if (isNew && !find(id)) {
      const index = own === files ? comment.index : noFile;

      start({ ...comment, index });
    }

    const now = find(id);

    if (now && problem !== '') {
      now.box.say(problem);
    }

    if (now && now.comment.text !== '') {
      changed(now.comment);
    }
  };

  if (aside !== true) {
    takers.add(take);
  }

  return {
    close(entries, known, leave) {
      const all = Array.from(entries);
      const late = all.filter(([, { box }]) => box.attaching() !== undefined);
      const waiting = new Map(late);

      const give = ({ comment, box }: Written) => {
        const isNew = !known.has(comment.id);

        takers.forEach((giveTo) => {
          giveTo({ comment, files, isNew, problem: box.problem() });
        });
      };

      const finish = () => {
        leave();

        for (const [, entry] of late) {
          give(entry);
          entry.box.field.close();
        }
      };

      takers.delete(take);

      for (const [id, entry] of all) {
        const { text } = entry.comment;

        if (waiting.has(id)) {
          continue;
        }

        // What this diff reports as it closes can get lost.
        if (aside === true && text.trim() !== '' && text !== known.get(id)) {
          give(entry);
        }

        entry.box.field.close();
      }

      if (late.length === 0) {
        leave();
      } else {
        const coming = late.flatMap(([, { box }]) => box.attaching() ?? []);

        Promise.all(coming).then(finish).catch(reportError);
      }

      return waiting;
    },
  };
};
