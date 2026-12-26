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
  readonly covered: Covered;
}

/** One version of the review, drawn in a pane of its own. */
interface Version<Given> extends Pick<
  View,
  'attaching' | 'close' | 'findPage' | 'ready' | 'show' | 'write'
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
export const swapVersions = <Given extends { readonly version: number }>(
  /** A version calls `putOff` when the reader asks it for a comment that it cannot start now. */
  draw: (given: Given, putOff: () => void, kept?: KeptReview) => Version<Given>,
  first: Given,
  /** Where the reader was when they closed this. */
  before?: KeptReview,
): {
  readonly follow: (next: Given) => void;
  readonly keep: () => KeptReview;
  readonly close: () => void;
} => {
  /** A newer version that draws out of sight, until its code is there. */
  let waiting: Version<Given> | undefined;
  /** What the reader wants to comment on, once the newer version shows. */
  let asked: Promise<Subject | undefined> | undefined;

  const putOff = () => {
    // The comment has no field yet, so the next letter would run a hotkey.
    ignoreTyping();

    if (waiting) {
      asked = shown.subject();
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

  const startAsked = async () => {
    const about = asked;

    asked = undefined;
    const subject = await about;

    if (subject) {
      shown.comment(subject);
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

    if (waiting !== newer) {
      return;
    }

    const { cursor = returning } = shown.writing();

    const page = cursor && (await newer.findPage(cursor.id, cursor.part ?? 0));

    if (waiting !== newer) {
      return;
    }

    // A file can have come in the meantime, and only this version can put it in its place.
    if (shown.attaching()) {
      await swapWhenReady(newer);
    } else {
      swap(page);
      await startAsked();
    }
  };

  const follow = (next: Given) => {
    if (next.version !== (waiting ?? shown).version) {
      const kept = (waiting ?? shown).leave(next);

      waiting?.close();
      waiting = draw(next, putOff, kept);
      swapWhenReady(waiting).catch(reportError);
    }

    (waiting ?? shown).follow(next);
  };

  /** What is drawn from a kept place stays out of sight until it is there. */
  const showFirst = async (version: Version<Given>) => {
    await version.ready();
    version.show();
  };

  if (before) {
    showFirst(shown).catch(reportError);
  }

  return { follow, keep: () => shown.keep(), close };
};
