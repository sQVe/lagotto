/** What a text field held, and where the cursor was. */
export interface Snapshot {
  readonly text: string;
  readonly from: number;
  readonly to: number;
}

export interface TextHistory {
  /** Remembers what was there before a change. Typing on in one place is one step, until a pause. */
  readonly record: (
    before: Snapshot,
    change: { readonly type: string; readonly at: number },
  ) => void;
  readonly undo: (now: Snapshot) => Snapshot | undefined;
  readonly redo: (now: Snapshot) => Snapshot | undefined;
}

interface Change {
  readonly before: Snapshot;
  readonly type: string;
  readonly at: number;
}

const pause = 1000;

const afterCursor = ({ text, to }: Snapshot) => text.length - to;

/** Whether the cursor is where a change of one letter would have left it. */
const isInPlace = (type: string, last: Snapshot, now: Snapshot) => {
  if (now.from !== now.to) {
    return false;
  }

  if (type === 'deleteContentForward') {
    return now.from === last.from;
  }

  const isTyping = type === 'insertText' || type === 'deleteContentBackward';

  return isTyping && afterCursor(now) === afterCursor(last);
};

const isTypingOn = (last: Change | undefined, { before, type, at }: Change) =>
  last?.type === type && at - last.at < pause && isInPlace(type, last.before, before);

/**
 * Undoes the changes to one text. The browser has a single history for the whole page, so there an
 * undo in one comment can change another, and drawing a comment again cuts it off.
 */
export const textHistory = (): TextHistory => {
  const past: Snapshot[] = [];
  const undone: Snapshot[] = [];
  let latest: Change | undefined;

  const step = (from: Snapshot[], to: Snapshot[]) => (now: Snapshot) => {
    let snapshot = from.pop();

    // A change that was given up, such as an unfinished input method, has nothing to undo.
    while (snapshot?.text === now.text) {
      snapshot = from.pop();
    }

    latest = undefined;

    if (snapshot) {
      to.push(now);
    }

    return snapshot;
  };

  return {
    record: (before, change) => {
      const next = { before, ...change };

      if (!isTypingOn(latest, next)) {
        past.push(before);
      }

      latest = next;
      undone.length = 0;
    },
    undo: step(past, undone),
    redo: step(undone, past),
  };
};
