import { Effect, Queue, Schema, Stream } from 'effect';
import { Command } from 'effect/ui';

import { latestCopy } from '../../kit/latestCopy.ts';
import { isUsable, readFonts } from '../../kit/style/codeStyle.ts';
import { selectedLine } from '../DiffView/selection/painted.ts';
import { ignoreTyping } from '../DiffView/strayTyping.ts';
import { controlOf, Setting } from '../settingsDialog/settingsDialog.ts';
import { copiedComments, ReviewMessage } from './definition.ts';

export const NewReviewComment = Command.make('NewReviewComment', { args: {} }, () =>
  Effect.sync(() => {
    // What the reader types before the field is there must not act on the list.
    ignoreTyping();

    return ReviewMessage.StartedReviewComment({ id: crypto.randomUUID() });
  }),
);

export const WaitForNotice = Command.make('WaitForNotice', { args: {}, mode: 'switch' }, () =>
  Effect.as(Effect.sleep('4 seconds'), ReviewMessage.CompletedNotice()),
);

/** Waits until the closing list can no longer be seen. Its style sheet sets a shorter fade. */
export const FadeSwitcher = Command.make('FadeSwitcher', { args: {}, mode: 'switch' }, () =>
  Effect.as(Effect.sleep('200 millis'), ReviewMessage.FadedSwitcher()),
);

/** The time that the list waits for the project before this one, which can be on a slow disk. */
export const WaitForProject = Command.make(
  'WaitForProject',
  { args: { opening: Schema.Int }, mode: 'switch' },
  ({ opening }) => Effect.as(Effect.sleep('1 second'), ReviewMessage.WaitedForProject({ opening })),
);

/** Goes to where the keys work, for a button that goes away. */
const focusAround = () => {
  const dialog = document.querySelector('dialog[open]');
  const inDialog = '.paletteInput, [aria-current="page"]';

  const place =
    dialog?.querySelector<HTMLElement>(inDialog) ??
    document.querySelector<HTMLElement>('.diff, .start button');

  place?.focus({ preventScroll: true });
};

/** Gives the reader time to press Undo. The focus must not go away with the button. */
export const WaitForDeleted = Command.make('WaitForDeleted', { args: {}, mode: 'switch' }, () =>
  Effect.sleep('5 seconds').pipe(
    Effect.map(() => {
      if (document.activeElement?.closest('.alerts')) {
        document.querySelector<HTMLElement>('.diff')?.focus({ preventScroll: true });
      }

      return ReviewMessage.PassedDeleted();
    }),
  ),
);

/** The same for a project that was removed, from a dialog or from the page. */
export const WaitForRemoved = Command.make('WaitForRemoved', { args: {}, mode: 'switch' }, () =>
  Effect.sleep('6 seconds').pipe(
    Effect.map(() => {
      if (document.activeElement?.closest('.alert')) {
        focusAround();
      }

      return ReviewMessage.PassedRemoved();
    }),
  ),
);

const nextFrame = Effect.callback<number>((resume) => {
  const frame = requestAnimationFrame((time) => {
    resume(Effect.succeed(time));
  });

  return Effect.sync(() => {
    cancelAnimationFrame(frame);
  });
});

/**
 * Moves the focus out of the sidebar as it closes, because a hidden element cannot keep it. The
 * button that opens it again is only drawn after that.
 */
export const LeaveSidebar = Command.make('LeaveSidebar', { args: {} }, () =>
  Effect.suspend(() => {
    const isInside = Boolean(document.activeElement?.closest('.sidebar'));

    return Effect.map(nextFrame, () => {
      if (isInside) {
        document.querySelector<HTMLElement>('.sidebarButton')?.focus({ preventScroll: true });
      }

      return ReviewMessage.LeftSidebar();
    });
  }),
);

/** Goes to the first review or button of the empty window. */
export const EnterStart = Command.make('EnterStart', { args: {} }, () =>
  Effect.map(nextFrame, () => {
    document.querySelector<HTMLElement>('.start button')?.focus();

    return ReviewMessage.MovedFocus();
  }),
);

/** Lets the reader go on in the diff, once the closed dialog has given the focus back elsewhere. */
export const FocusDiff = Command.make('FocusDiff', { args: {} }, () =>
  Effect.map(nextFrame, () => {
    document.querySelector<HTMLElement>('.diff')?.focus({ preventScroll: true });

    return ReviewMessage.FocusedDiff();
  }),
);

/** Puts the cursor after what was filled in, so that the reader can type on. */
export const GoToEnd = Command.make('GoToEnd', { args: {} }, () =>
  Effect.map(nextFrame, () => {
    const field = document.querySelector<HTMLInputElement>('dialog[open] .paletteInput');

    field?.focus();
    field?.setSelectionRange(field.value.length, field.value.length);

    return ReviewMessage.WentToEnd();
  }),
);

/**
 * Goes to the diff once the menu has given the focus back. That ends an edit first, so that a text
 * the reader just emptied can come back too.
 */
export const LeaveComments = Command.make(
  'LeaveComments',
  { args: { version: Schema.Int } },
  ({ version }) =>
    Effect.gen(function* () {
      yield* nextFrame;
      yield* nextFrame;
      document.querySelector<HTMLElement>('.diff')?.focus({ preventScroll: true });
      // The diff says a moment later that the emptied comment went away.
      yield* nextFrame;

      return ReviewMessage.RemovedComments({ version });
    }),
);

/** Goes on in the diff when the button that was pressed is gone, because the focus went with it. */
export const KeepFocus = Command.make('KeepFocus', { args: {} }, () =>
  Effect.map(nextFrame, () => {
    if (document.activeElement === document.body) {
      document.querySelector<HTMLElement>('.diff')?.focus({ preventScroll: true });
    }

    return ReviewMessage.MovedFocus();
  }),
);

const focusFirst = (selector: string) => {
  const place = document.querySelector<HTMLElement>(selector);

  // The button that clears files can be focused too, so ask for a row.
  const row = place?.shadowRoot?.querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]');

  (row ?? place)?.focus();

  return ReviewMessage.MovedFocus();
};

export const FocusList = Command.make('FocusList', { args: {} }, () =>
  Effect.sync(() => focusFirst('.fileTree > :first-child')),
);

export const FocusSearch = Command.make('FocusSearch', { args: {} }, () =>
  Effect.sync(() => focusFirst('.searchQuery')),
);

/** The text that is selected in the diff, and whether the reader is in the field to search it. */
export const ReadSelected = Command.make(
  'ReadSelected',
  { args: { closes: Schema.Boolean } },
  ({ closes }) =>
    Effect.gen(function* () {
      if (document.activeElement?.matches('.textQuery') !== true) {
        ignoreTyping();
      }

      yield* nextFrame;

      const isInField = document.activeElement?.matches('.textQuery') === true;
      // What the reader typed stays when they come from there.
      const selected = isInField ? '' : selectedLine();

      return ReviewMessage.PressedSearch({ again: closes && isInField, selected });
    }),
);

export const FocusTextField = Command.make('FocusTextField', { args: {} }, () =>
  Effect.sync(() => focusFirst('.textQuery')),
);

/** Goes from the field to the chosen match below it. */
export const EnterMatches = Command.make('EnterMatches', { args: {} }, () =>
  Effect.sync(() => focusFirst('.matchList [tabindex="0"]')),
);

const enterField = (selector: string) => {
  const field = document.querySelector<HTMLInputElement>(selector);

  if (field && document.activeElement !== field) {
    field.focus();
    field.select();
  }
};

/** Goes to a field once it is drawn and the closed menu has let go of the focus. */
const enterDrawnField = Effect.fnUntraced(function* (selector: string) {
  // At once when it can, because what the reader types next must not reach the diff.
  yield* nextFrame;
  enterField(selector);
  // The menu that asked for it can have taken the focus back.
  yield* nextFrame;
  enterField(selector);
});

export const EnterSearch = Command.make('EnterSearch', { args: {}, mode: 'switch' }, () =>
  Effect.as(enterDrawnField('.textQuery'), ReviewMessage.MovedFocus()),
);

/**
 * Does what Enter asked for before there was an answer, unless the reader went elsewhere since.
 * Without a match, they go back to the field to type something else.
 */
export const GoOnFromSearch = Command.make(
  'GoOnFromSearch',
  { args: { back: Schema.Boolean, found: Schema.Boolean } },
  ({ back, found }) =>
    Effect.gen(function* () {
      yield* nextFrame;
      yield* nextFrame;

      const isInDiff = document.activeElement === document.querySelector('.diff');
      const isHere = isInDiff && document.querySelector('.textQuery') !== null;

      if (isHere && found) {
        return ReviewMessage.SteppedMatch({ back });
      }

      if (isHere) {
        enterField('.textQuery');
      }

      return ReviewMessage.MovedFocus();
    }),
);

/**
 * Goes to a setting that was asked for, or from the button that put it back, which is gone then.
 * Settings takes the focus when it opens, so wait until it has.
 */
export const FocusSetting = Command.make(
  'FocusSetting',
  { args: { setting: Setting } },
  ({ setting }) => Effect.map(nextFrame, () => focusFirst('#' + controlOf(setting))),
);

/** Gives the focus to what took the place of the control of a setting, unless it is elsewhere. */
export const RefocusSetting = Command.make(
  'RefocusSetting',
  { args: { setting: Setting } },
  ({ setting }) =>
    Effect.map(nextFrame, () => {
      const focused = document.activeElement;
      // A button that was just disabled keeps the focus for one more frame.
      const isLost = focused === document.body || focused?.matches(':disabled') === true;

      return isLost ? focusFirst('#' + controlOf(setting)) : ReviewMessage.MovedFocus();
    }),
);

/** Keeps the focus in the dialog, whose button for a project went away with it. */
export const LeaveRemoved = Command.make('LeaveRemoved', { args: {} }, () =>
  Effect.map(nextFrame, () => {
    focusAround();

    return ReviewMessage.MovedFocus();
  }),
);

/** Goes to the way back from the page of a project, or to the row of the one whose page closed. */
export const FocusProject = Command.make(
  'FocusProject',
  { args: { from: Schema.optionalKey(Schema.String) } },
  ({ from }) =>
    Effect.map(nextFrame, () => {
      const row = from === undefined ? undefined : `[data-project="${CSS.escape(from)}"]`;

      return focusFirst(row ?? '.settingsBack');
    }),
);

const besidePlaces = [
  '.beside .besideList [aria-current]',
  '.beside .matchList [tabindex="0"]',
  '.beside .textQuery',
  '.beside .diff',
  '.beside',
];

/** Goes to the first of the places. Beside the diff, a key brings an outline, and the mouse none. */
const enter = (places: readonly string[]) => {
  const found = places.flatMap((place) => document.querySelector<HTMLElement>(place) ?? []);
  const { dataset } = document.documentElement;
  const isByKey = dataset['pointing'] === 'typed';

  if (isByKey && found[0]?.closest('.beside')) {
    delete dataset['pointing'];
  }

  // The browser alone would show no outline when the last key was a hotkey with Ctrl.
  found[0]?.focus({ preventScroll: true, focusVisible: true });

  // A list is drawn anew from its top.
  if (found[0]?.matches('button') === true) {
    found[0].scrollIntoView({ block: 'nearest' });
  }
};

const isWaitingBeside = () => document.querySelector('.beside [data-waiting]') !== null;

/** About a second. */
const mostFrames = 60;

const hasSelected = () => document.querySelector('.diff[data-menu="selection"]') !== null;

/** Whether a key or the pointer was pressed since this was asked for. */
const watchPresses = Effect.map(Effect.abortSignal, (signal) => {
  let hasPressed = false;

  const press = () => {
    hasPressed = true;
  };

  document.addEventListener('keydown', press, { signal, capture: true });
  document.addEventListener('pointerdown', press, { signal, capture: true });

  return () => hasPressed;
});

/** Goes into the area beside the diff once it is drawn, unless the reader selects lines first. */
export const EnterBeside = Command.make('EnterBeside', { args: {}, mode: 'switch' }, () =>
  Effect.gen(function* () {
    const hasPressed = yield* watchPresses;

    yield* nextFrame;
    yield* nextFrame;

    // A file that goes back to its place is out of sight until it is there, and cannot be focused.
    for (let frames = 0; frames < mostFrames && isWaitingBeside(); frames++) {
      yield* nextFrame;
    }

    // The keys that go on from the selected lines work only where the focus is.
    if (!hasPressed() || !hasSelected()) {
      enter(besidePlaces);
    }

    return ReviewMessage.MovedFocus();
  }).pipe(Effect.scoped),
);

/** Goes on to what the area shows once that is read, unless the reader went elsewhere since. */
export const EnterDrawn = Command.make('EnterDrawn', { args: {}, mode: 'switch' }, () =>
  Effect.gen(function* () {
    yield* nextFrame;
    yield* nextFrame;

    if (document.activeElement?.matches('body, .beside') === true) {
      enter(besidePlaces);
    }

    return ReviewMessage.MovedFocus();
  }),
);

/** Scrolls to the marked row of the list, which a key outside the list went to. */
export const ShowRow = Command.make('ShowRow', { args: {}, mode: 'switch' }, () =>
  Effect.gen(function* () {
    yield* nextFrame;
    yield* nextFrame;
    document.querySelector('.beside [aria-current]')?.scrollIntoView({ block: 'nearest' });

    return ReviewMessage.MovedFocus();
  }),
);

/** The file that the keyboard is on in the list, or else the current one. */
export const ReadPointed = Command.make('ReadPointed', { args: {} }, () =>
  Effect.sync(() => {
    const { activeElement } = document;
    const inner = activeElement?.shadowRoot?.activeElement ?? activeElement;
    const { menu, menuIndex } = inner instanceof HTMLElement ? inner.dataset : {};
    const isFile = menu === 'file' || menu === 'foundFile';

    const pointed = isFile && menuIndex !== undefined ? { index: Number(menuIndex) } : {};

    return ReviewMessage.OpenedBeside(pointed);
  }),
);

/** Says when the reader goes on, so that what they were told can go. */
export const keyPresses = (told: string): Stream.Stream<typeof ReviewMessage.Type> =>
  Stream.callback<typeof ReviewMessage.Type>(
    Effect.fnUntraced(function* (queue) {
      const signal = yield* Effect.abortSignal;

      const pass = () => {
        Queue.offerUnsafe(queue, ReviewMessage.PassedNotice({ told }));
      };

      const press = (event: KeyboardEvent) => {
        if (!event.repeat) {
          pass();
        }
      };

      // Before the key does something that says something new.
      globalThis.addEventListener('keydown', press, { signal, capture: true });
      yield* Effect.forkScoped(Effect.delay(Effect.sync(pass), '4 seconds'));
    }),
  );

const isInDiffItself = () => {
  const { activeElement } = document;

  return activeElement !== null && activeElement === document.querySelector('.detail .diff');
};

/**
 * Enter on the diff, as in the field of the search. Buttons and comments in the diff keep the key.
 * One long press counts once, also when it began in the field.
 */
export const diffEnters: Stream.Stream<typeof ReviewMessage.Type> = Stream.callback<
  typeof ReviewMessage.Type
>(
  Effect.fnUntraced(function* (queue) {
    const signal = yield* Effect.abortSignal;

    const press = (event: KeyboardEvent) => {
      const isModified = event.ctrlKey || event.metaKey || event.altKey;
      const isTaken = event.defaultPrevented || event.repeat || event.isComposing;
      const isEnter = event.key === 'Enter' && !isModified;

      if (isEnter && !isTaken && isInDiffItself()) {
        event.preventDefault();
        Queue.offerUnsafe(queue, ReviewMessage.SteppedMatch({ back: event.shiftKey }));
      }
    };

    document.addEventListener('keydown', press, { signal });
  }),
);

/** The row that the keyboard is on in a list of lines, if it is on one. */
const rowInList = () => {
  const { activeElement } = document;
  const line = activeElement?.closest<HTMLElement>('.matchLine[data-row]');

  return line ? { row: Number(line.dataset['row']) } : {};
};

/** The line that the keyboard is on in the list of a search. */
export const ReadMatchRow = Command.make('ReadMatchRow', { args: {} }, () =>
  Effect.sync(() => ReviewMessage.AskedMatch(rowInList())),
);

/** The line that the keyboard is on in a list of places, to copy it. */
export const ReadPlaceRow = Command.make('ReadPlaceRow', { args: {} }, () =>
  Effect.sync(() => ReviewMessage.AskedPlaceRow(rowInList())),
);

export const CopyPlace = Command.make(
  'CopyPlace',
  { args: { text: Schema.String, name: Schema.String } },
  ({ text, name }) =>
    Effect.tryPromise(() => latestCopy(navigator.clipboard.writeText(text))).pipe(
      Effect.match({
        onSuccess: (isCopied) =>
          isCopied ? ReviewMessage.CopiedPlace({ name }) : ReviewMessage.NotedCopy(),
        onFailure: () => ReviewMessage.FailedCopy(),
      }),
    ),
);

/** In a narrow window, the area lies over the rest of the review, or over the list of files. */
const isCovered = () => {
  const { activeElement } = document;

  if (!activeElement || activeElement.closest('.beside')) {
    return false;
  }

  const { left, top } = activeElement.getBoundingClientRect();

  return document.elementFromPoint(left + 1, top + 1)?.closest('.beside') != null;
};

/** Goes to the field that filters the files, also when the area beside the diff lies over it. */
export const EnterFilter = Command.make('EnterFilter', { args: {}, mode: 'switch' }, () =>
  Effect.gen(function* () {
    // What the reader types next must not reach the diff.
    ignoreTyping();
    yield* enterDrawnField('.searchQuery');

    return isCovered() ? ReviewMessage.UncoveredDiff() : ReviewMessage.MovedFocus();
  }),
);

/** Goes on to the diff and the area beside it (1), or back as far as the diff (-1). */
export const MoveToArea = Command.make(
  'MoveToArea',
  { args: { direction: Schema.Literals([1, -1]) } },
  ({ direction }) =>
    Effect.sync(() => {
      const { activeElement } = document;
      const isInList = activeElement?.closest('.sidebar') != null;
      const isBeside = activeElement?.closest('.beside') != null;

      if (direction === 1 && !isInList) {
        enter(besidePlaces);
      } else if (isBeside || direction === 1) {
        enter(['.detail .diff']);
      }

      // It would hide what the reader is at now.
      return isCovered() ? ReviewMessage.UncoveredDiff() : ReviewMessage.MovedFocus();
    }),
);

export const CopyComments = Command.make(
  'CopyComments',
  { args: { text: Schema.String, ...copiedComments } },
  ({ text, ...copied }) =>
    Effect.tryPromise(() => latestCopy(navigator.clipboard.writeText(text))).pipe(
      Effect.match({
        onSuccess: (isCopied) =>
          isCopied ? ReviewMessage.CopiedComments(copied) : ReviewMessage.NotedCopy(),
        onFailure: () => ReviewMessage.FailedCopy(),
      }),
    ),
);

export const CopyBranch = Command.make(
  'CopyBranch',
  { args: { branch: Schema.String } },
  ({ branch }) =>
    Effect.tryPromise(() => latestCopy(navigator.clipboard.writeText(branch))).pipe(
      Effect.match({
        onSuccess: () => ReviewMessage.CompletedNotice(),
        onFailure: () => ReviewMessage.FailedCopy(),
      }),
    ),
);

export const CheckFont = Command.make(
  'CheckFont',
  { args: { font: Schema.String }, mode: 'switch' },
  ({ font }) => Effect.sync(() => ReviewMessage.CheckedFont({ lacksFont: !isUsable(font) })),
);

/** Wait for focus on the font field because the browser may ask for permission. */
export const ReadFonts = Command.make('ReadFonts', { args: {} }, () =>
  Effect.map(Effect.promise(readFonts), (fonts) => ReviewMessage.FoundFonts({ fonts })),
);
