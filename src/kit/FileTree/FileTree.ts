import { Effect, Fiber, Queue, Schema, Stream } from 'effect';
import { Mount } from 'effect/ui';
import { Html, HtmlSubscription } from 'effect/ui/html';

import { Messages, Props, props } from './model.ts';
import type { Folds, Report, View } from './model.ts';
import { drawTree } from './tree.ts';

const selectDelay = '48 millis';

/** What the reader did in the list. The page hears it, so it can hold only one list. */
export const actsInTree = 'lagotto:actsInTree';

const isMessage = Schema.is(Messages);

/**
 * Tells what the reader did before the browser goes on to the next key. A queue answers later, and a
 * hotkey right after a click would act on the file before.
 */
const tell = (message: typeof Messages.Type) => {
  document.dispatchEvent(new CustomEvent(actsInTree, { detail: message }));
};

const sameParts = (first: View['parts'], second: View['parts']): boolean => {
  if (first === second) {
    return true;
  }

  if (first.length !== second.length) {
    return false;
  }

  return first.every((part, position) => {
    const other = second[position];

    return other !== undefined && part.index === other.index && part.left === other.left;
  });
};

/** Whether a button on a heading comes, goes or says something else. */
const describesOther = (next: View, view: View) =>
  next.actions.some(({ heading }, place) => {
    const before = view.actions[place]?.heading;

    return heading?.name !== before?.name || heading?.detail !== before?.detail;
  });

/** Whether some rows say something else about their files. */
const looksDifferent = (next: View, view: View) => {
  const isRecounted = next.hideWhitespace !== view.hideWhitespace || next.exposed !== view.exposed;
  const isMoved = next.queue !== view.queue || next.changed !== view.changed;
  const isCleared = next.cleared !== view.cleared || describesOther(next, view);
  const isViewedSame = next.viewed === view.viewed && sameParts(next.parts, view.parts);
  const isMarked = !isViewedSame || next.selection !== view.selection;
  const isCommented = next.commented.join(',') !== view.commented.join(',');

  const isUpdated = next.updated !== view.updated || next.outdated !== view.outdated;

  return [isRecounted, isMoved, isCleared, isMarked, isUpdated, isCommented].includes(true);
};

/** Whether the list goes back to the current file, also when that is still the same one. */
const returnsToCurrent = (next: View, view: View) => {
  const isOpened = next.open && !view.open;
  const isEnded = next.selection.length === 0 && view.selection.length > 0;

  return isOpened || isEnded;
};

export const RenderTree = Mount.makeStream(
  'RenderTree',
  { args: props },
  (node: HTMLElement, { files, fold: firstFold, ...initial }, changes) =>
    Stream.callback<typeof Messages.Type>(
      Effect.fnUntraced(function* (queue) {
        const report: Report = {
          open: (index: number) => {
            tell(Messages.Selected({ index }));
          },
          toggled: (toggledFiles: readonly number[]) => {
            tell(Messages.ToggledFiles({ files: toggledFiles }));
          },
          extended: (reached: readonly number[], adding: boolean, from?: readonly number[]) => {
            const start = from === undefined ? {} : { from };

            tell(Messages.ExtendedSelection({ files: reached, adding, ...start }));
          },
          // The first of these comes before anything listens to the page.
          folders: (folders: Folds) => {
            Queue.offerUnsafe(queue, Messages.ChangedFolders({ folders }));
          },
          left: () => {
            tell(Messages.LeftTop());
          },
          passed: () => {
            tell(Messages.PassedOn());
          },
          heading: (section: string) => {
            tell(Messages.PickedHeading({ section }));
          },
          row: (index: number, section: string) => {
            tell(Messages.PickedRow({ index, section }));
          },
          sorted: (index: number, by: number) => {
            tell(Messages.SortedFile({ index, by }));
          },
          dropped: (dropped: readonly number[], section: string, before?: number) => {
            const place = before === undefined ? {} : { before };

            tell(Messages.Dropped({ files: dropped, section, ...place }));
          },
          folder: (inside?: readonly number[]) => {
            const about = inside === undefined ? {} : { files: inside };

            tell(Messages.FocusedFolder(about));
          },
          escaped: () => {
            tell(Messages.PressedEscape());
          },
        };

        let view: View = initial;
        let drawn = files;
        let folded = firstFold.sequence;
        let active: number | undefined;
        /** Whether the review went to the file that is shown next. */
        let isGoing = false;
        let pendingSelect: Fiber.Fiber<void> | undefined;
        const tree = drawTree(node, files, view, report);

        const close = () => {
          tree.close();
        };

        const cancelPending = Effect.suspend(() => {
          const fiber = pendingSelect;

          pendingSelect = undefined;

          return fiber ? Fiber.interrupt(fiber) : Effect.void;
        });

        const show = (index: number) => {
          tree.select(index, isGoing);
          isGoing = false;
        };

        const selectLater = Effect.sleep(selectDelay).pipe(
          Effect.andThen(
            Effect.sync(() => {
              pendingSelect = undefined;

              if (active !== undefined) {
                show(active);
              }
            }),
          ),
        );

        const follow = Effect.fnUntraced(function* ({
          selected,
          fold,
          files: nextFiles,
          ...next
        }: typeof Props.Type) {
          const arranged = nextFiles !== drawn || next.sections !== view.sections;
          const redrawn = looksDifferent(next, view);
          const returned = returnsToCurrent(next, view);
          const initialMount = active === undefined;

          isGoing ||= next.moves !== view.moves;

          view = next;
          drawn = nextFiles;

          if (arranged) {
            tree.arrange(view, nextFiles);
          }

          if (redrawn) {
            tree.view(view);
          }

          if (fold.sequence !== folded) {
            folded = fold.sequence;
            tree.fold(fold.closed);
          }

          if (arranged || returned || initialMount) {
            yield* cancelPending;
            active = selected;
            show(selected);

            return;
          }

          if (selected !== active) {
            active = selected;
            // Starting over at each file would leave the list behind while a key is held down.
            pendingSelect ??= yield* selectLater.pipe(Effect.forkScoped);
          }
        });

        yield* Effect.addFinalizer(() => Effect.sync(close));
        yield* Stream.runForEach(changes, follow).pipe(Effect.forkScoped);
      }),
    ),
);

export const FileTree = Html.component({
  name: 'FileTree',
  props: Props,
  model: Schema.Null,
  message: Messages,
  events: Messages,
}).make({
  init: () => null,
  update: {
    Selected: (context, message) => context.emit(message),
    ToggledFiles: (context, message) => context.emit(message),
    ExtendedSelection: (context, message) => context.emit(message),
    ChangedFolders: (context, message) => context.emit(message),
    LeftTop: (context, message) => context.emit(message),
    PassedOn: (context, message) => context.emit(message),
    PickedHeading: (context, message) => context.emit(message),
    PickedRow: (context, message) => context.emit(message),
    FocusedFolder: (context, message) => context.emit(message),
    SortedFile: (context, message) => context.emit(message),
    Dropped: (context, message) => context.emit(message),
    PressedEscape: (context, message) => context.emit(message),
  },
  subscriptions: () => [
    HtmlSubscription.onCustomEvent(actsInTree, ({ detail }) =>
      isMessage(detail) ? detail : undefined,
    ),
  ],
  view: (h) =>
    h.nav.class('fileTree').attr('aria-label', 'Changed files').onMount(RenderTree(h.props)),
});
