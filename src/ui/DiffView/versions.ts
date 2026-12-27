import type { Writing } from './comments/comments.ts';
import type { Covered } from './comments/lines.ts';
import type { KeptReview } from './kept/kept.ts';
import { ignoreTyping } from './strayTyping.ts';
import type { viewport } from './viewport.ts';

type View = ReturnType<typeof viewport>;

type Page = Awaited<ReturnType<View['findPage']>>;

/** Lines to comment on, for another version of the review to find them again. */
export interface Subject {
  readonly file: {
    readonly path: string;
    readonly from?: string;
    readonly status: string;
    readonly version?: string;
  };
  readonly covered?: Covered;
}

interface Request {
  readonly version: number;
  readonly act: string;
  /** Goes up with each request of the reader. */
  readonly sequence: number;
}

/** A comment that starts once the newer version shows. */
interface Postponed {
  readonly subject: Promise<Subject | undefined>;
  /** Whether the reader is still where they asked for it. */
  readonly isHere: () => boolean;
}

/** One version of the review, drawn in a pane of its own. */
interface Version<Given> extends Pick<
  View,
  'attaching' | 'close' | 'findPage' | 'holdPlace' | 'ready' | 'show' | 'write'
> {
  readonly version: number;
  readonly follow: (next: Given) => void;
  /** Says what a newer version goes on from. */
  readonly leave: (next: Given) => KeptReview;
  /** Says where the reader is, to go back to the same version. */
  readonly keep: () => KeptReview;
  /** What the reader typed that the review did not know of when this version was left. */
  readonly writing: () => Writing;
  /** What a comment would be about now. */
  readonly subject: () => Promise<Subject | undefined>;
  /** Starts a comment on lines of an older version, if they are the same here. */
  readonly comment: (subject: Subject) => void;
  /** Whether a comment is there, and its file too. */
  readonly hasComment: (id: string) => boolean;
  readonly hasFocus: () => boolean;
  readonly focus: () => void;
}

/** Shows the newest version of the review. The one before stays on screen until its code is there. */
export const swapVersions = <Given extends Request>(
  /** A version calls `putOff` when the reader asks it for a comment that it cannot start now. */
  draw: (given: Given, putOff: (file?: Subject) => void, kept?: KeptReview) => Version<Given>,
  first: Given,
  /** Where the reader was when they closed this. */
  before?: KeptReview,
): {
  readonly follow: (next: Given) => void;
  readonly keep: () => KeptReview;
  readonly attaching: View['attaching'];
  readonly close: () => void;
} => {
  /** A newer version that draws out of sight, until its code is there. */
  let waiting: Version<Given> | undefined;
  let asked: Postponed | undefined;
  let { sequence } = first;

  const putOff = (file?: Subject) => {
    // The comment has no field yet, so the next letter would run a hotkey.
    ignoreTyping();

    if (waiting) {
      const { activeElement } = document;
      const isInPlace = shown.holdPlace();
      const isHere = () => isInPlace() && document.activeElement === activeElement;

      // Lines that cannot be read take no comment.
      const subject = file ? Promise.resolve(file) : shown.subject().catch(() => undefined);

      asked = { subject, isHere };
    }
  };

  let shown = draw(first, putOff, before);

  /** The comment that the reader goes back to when a dialog closes. */
  let returning: Writing['cursor'];

  const giveCursor = (version: Version<Given>, page?: Page) => {
    const cursor = returning;

    if (version !== shown) {
      return;
    }

    returning = undefined;

    const { activeElement } = document;
    const isInClosed = activeElement?.closest('dialog:not(:modal)') != null;

    // The browser gives the focus back itself, but not to a version that is gone.
    if (activeElement === document.body || isInClosed) {
      shown.focus();
    }

    if (cursor && shown.hasFocus() && shown.hasComment(cursor.id)) {
      shown.write({ texts: new Map(), cursor }, page);
    }
  };

  const swap = (page?: Page) => {
    if (waiting) {
      const hadFocus = shown.hasFocus();
      const { texts, problems = new Map(), cursor = returning } = shown.writing();
      const dialog = document.querySelector('dialog:modal');
      const next = waiting;

      waiting.show();
      shown.close();
      shown = waiting;
      waiting = undefined;

      if (hadFocus) {
        shown.focus();
      }

      shown.write({ texts, problems });
      returning = cursor;

      if (dialog) {
        const back = () => {
          giveCursor(next, page);
        };

        dialog.addEventListener('close', back, { once: true });
      } else {
        giveCursor(next, page);
      }

      // Its file can be gone, or its page too slow to read.
      if (cursor && document.activeElement?.matches('.commentField') !== true) {
        ignoreTyping();
      }
    }
  };

  const close = () => {
    if (shown.writing().cursor) {
      ignoreTyping();
    }

    waiting?.close();
    shown.close();
  };

  const swapWhenReady = async (newer: Version<Given>) => {
    await newer.ready();
    await shown.attaching();

    const request = asked;
    // The older version cannot read these lines any more once it closes.
    const subject = await request?.subject;

    if (waiting !== newer) {
      return;
    }

    const { cursor = returning } = shown.writing();

    const page = cursor && (await newer.findPage(cursor.id, cursor.part ?? 0));

    if (waiting !== newer) {
      return;
    }

    // A file or a request can have come in the meantime, and only this version can take it.
    if (shown.attaching() || asked !== request) {
      await swapWhenReady(newer);
    } else {
      const isHere = request?.isHere() === true;

      asked = undefined;
      swap(page);

      if (subject && isHere) {
        shown.comment(subject);
      }
    }
  };

  const follow = (next: Given) => {
    if (next.version !== (waiting ?? shown).version) {
      const kept = (waiting ?? shown).leave(next);

      // It takes earlier requests as done, but a comment can be asked for just as it comes.
      const given =
        next.act === 'comment' || next.act === 'fileComment' ? { ...next, sequence } : next;

      waiting?.close();
      waiting = draw(given, putOff, kept);
      swapWhenReady(waiting).catch(reportError);
    }

    // The reader wants something else by now, or the comment again.
    if (next.sequence !== sequence) {
      ({ sequence } = next);
      asked = undefined;
    }

    (waiting ?? shown).follow(next);
  };

  // Page Down and the arrow keys only scroll what has the focus.
  const focusIfIdle = (version: Version<Given>) => {
    if (version === shown && document.activeElement === document.body) {
      version.focus();
    }
  };

  /** What is drawn from a kept place stays out of sight until it is there. */
  const showFirst = async (version: Version<Given>) => {
    await version.ready();
    version.show();
    focusIfIdle(version);
  };

  if (before) {
    showFirst(shown).catch(reportError);
  } else {
    focusIfIdle(shown);
  }

  return { follow, keep: () => shown.keep(), attaching: () => shown.attaching(), close };
};
