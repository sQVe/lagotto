import { Effect, Equal, Queue, Schema, Stream } from 'effect';
import { Mount, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';

import { CommentKey } from '../../core/choices/choices.ts';
import { LineRanges, Lines } from '../../core/lineRanges.ts';
import {
  commentedFile,
  Covered,
  layouts,
  noFile,
  ReadingPlace,
  ShownComment,
  Start,
} from '../../core/review.ts';
import { nearestNow, sameDiff, sameFiles, stillListed } from '../reload/sameFiles.ts';
import { Act } from './acts.ts';
import type { Asked } from './comments/about.ts';
import { fileLeft } from './kept/fileLeft.ts';
import { asideOf, placeBefore, startsAtLine } from './kept/firstPlace.ts';
import { moveKept } from './kept/kept.ts';
import type { KeptReview } from './kept/kept.ts';
import { leavePlace, leftPlace, watchPlace, watchStops } from './kept/leftPlaces.ts';
import { moveKeptAndLost } from './kept/moveKeptAndLost.ts';
import { placeToSave } from './kept/readingPlace.ts';
import { Pages, readersFor } from './pageReaders.ts';
import { swapVersions } from './versions.ts';
import type { Subject } from './versions.ts';
import { viewport } from './viewport.ts';

const Picked = Schema.Struct({
  index: Schema.Int,
  lines: Lines,
  quiet: Schema.optionalKey(Schema.Boolean),
});

const Search = Schema.Struct({
  query: Schema.String,
  lines: Schema.Array(
    Schema.Struct({
      file: Schema.Int,
      kind: Schema.Literals(['added', 'removed', 'unchanged']),
      line: Schema.Int,
      places: Schema.optionalKey(Schema.Tuple([Start, Start])),
      count: Schema.Int,
    }),
  ),
  row: Schema.Int,
  nth: Schema.Int,
});

/** A line of one version of a file. */
export const Spot = Schema.Struct({
  side: Schema.Literals(['left', 'right']),
  line: Schema.Int,
  /** Whether to open the hidden code that it is in, and the last line to select from there on. */
  opens: Schema.optionalKey(Schema.Boolean),
  to: Schema.optionalKey(Schema.Int),
});

/** A name in a line of one version of a file, by the characters that it takes. */
export const NamePlace = Schema.Struct({
  index: Schema.Int,
  side: Spot.fields.side,
  line: Schema.Int,
  start: Schema.Int,
  end: Schema.Int,
});

/** A character of a name that the reader asks about, or the first of some lines. */
export const NameSpot = Schema.Struct({
  index: Schema.Int,
  side: Spot.fields.side,
  line: Schema.Int,
  character: Schema.Int,
  /** The last of the selected lines, to ask about the function around them. */
  last: Schema.optionalKey(Schema.Int),
});

const lineCounts = { additions: Schema.Int, deletions: Schema.Int };

/**
 * What the whole review shows of a file, while only its edits since an earlier load are on screen:
 * the same, nothing, or this many lines.
 */
export const InWhole = Schema.Union([
  Schema.Literals(['same', 'none']),
  Schema.Struct({
    ...lineCounts,
    /** Whether it has edits since, and does not only show for its comment. */
    isEdited: Schema.Boolean,
    /** The same without whitespace changes, when that hides something. */
    quiet: Schema.optionalKey(Schema.Struct(lineCounts)),
  }),
]);

const props = {
  /** Changes when the changes are loaded again, together with the files. */
  version: Schema.Int,
  files: Schema.Array(
    Schema.Struct({
      path: Schema.String,
      /** The path as the header shows it, when that differs. */
      shownPath: Schema.optionalKey(Schema.String),
      from: Schema.optionalKey(Schema.String),
      status: Schema.String,
      old: Schema.optionalKey(Schema.String),
      version: Schema.optionalKey(Schema.String),
      closed: Schema.optionalKey(Schema.Boolean),
      ...layouts,
      /** The diff without whitespace changes, when that hides something. */
      quiet: Schema.optionalKey(
        Schema.Struct({
          ...layouts,
          starts: Schema.Struct({ quiet: Schema.Array(Start), whole: Schema.Array(Start) }),
        }),
      ),
      pageStarts: Schema.optionalKey(Schema.Array(Start)),
      markdown: Schema.optionalKey(Schema.Boolean),
      image: Schema.optionalKey(Schema.Boolean),
      picture: Schema.optionalKey(Schema.Boolean),
      label: Schema.String,
      note: Schema.optionalKey(Schema.String),
      kind: Schema.String,
      /** Whether it has no changes, so that nobody can view, move or comment on it. */
      unchanged: Schema.optionalKey(Schema.Boolean),
      inWhole: Schema.optionalKey(InWhole),
    }),
  ),
  /** Which files to draw, and in what order. */
  listed: Schema.Array(Schema.Int),
  /** The files that a filter left out, to go back to the same line of when they come back. */
  leftFor: Schema.optionalKey(Schema.Array(Schema.Int)),
  /** Whether Markdown and SVG files open rendered. A change applies the next time the diff is mounted. */
  rendered: Schema.Boolean,
  layout: Schema.Literals(['automatic', 'split', 'connected', 'unified']),
  wrap: Schema.Boolean,
  /** The font of the code, or nothing for the one that comes with Lagotto. */
  font: Schema.String,
  /** The size of the code, in pixels. */
  textSize: Schema.Int,
  tabWidth: Schema.Int,
  commentKey: CommentKey,
  hideWhitespace: Schema.Boolean,
  /** The files that show their whitespace changes all the same. */
  exposed: Schema.Array(Schema.Int),
  /** Which files the reviewer has viewed. A change closes or opens the file. */
  viewed: Schema.Array(Schema.Int),
  /** Which of them the reader just finished. They stay open until the review goes on. */
  finishing: Schema.Array(Schema.Int),
  /** Which files are viewed in part. */
  parts: Schema.Array(Schema.Struct({ ...Picked.fields, left: Schema.Int })),
  /** Which files changed after they were viewed. */
  changed: Schema.Array(Schema.Int),
  /** Which files were cleared without reading them, and which of them changed since. */
  cleared: Schema.Array(Schema.Struct({ index: Schema.Int, changed: Schema.Boolean })),
  /** The comments of the review. The text in a box counts from the moment it is there. */
  comments: Schema.Array(ShownComment),
  /** Which files are out of date, and whether each still differs from the base. */
  newer: Schema.Array(Schema.Struct({ index: Schema.Int, differs: Schema.Boolean })),
  /** Which files came with the last load, until the reader has been there. */
  updated: Schema.Array(Schema.Int),
  search: Schema.optionalKey(Search),
  /** The file that a newer version starts at: where the reader left it, or else at its first change. */
  startsAt: Schema.optionalKey(Schema.Int),
  /** Where the reader left the review, when this is the first version of it that shows. */
  place: Schema.optional(ReadingPlace),
  /** Whether a newer version holds the current change in place, and not the top of the screen. */
  holdsCurrent: Schema.optionalKey(Schema.Boolean),
  /** Whether a newer version goes on at the closest line when the code at the place is gone. */
  takesClosest: Schema.optionalKey(Schema.Boolean),
  /** The line to go to, which stays the same until the next one. */
  noteId: Schema.optional(Schema.String),
  line: Schema.optionalKey(Spot),
  /** The name to mark, which the reader went to. */
  named: Schema.optionalKey(NamePlace),
  /** Whether it is beside another diff, so that only keys pressed inside it are for it. */
  aside: Schema.optionalKey(Schema.Boolean),
  /** What to do with which file, once each time `sequence` changes. */
  act: Act,
  /**
   * A file, or for a step 1 for the next change and -1 for the previous one. To locate the reader in
   * any file, it is -1.
   */
  target: Schema.Int,
  sequence: Schema.Int,
  /** Whether Space stays at the place that a list led to. */
  stays: Schema.optionalKey(Schema.Boolean),
};

const Props = Schema.Struct(props);

/** Whether a file hides code, or shows all of it because the reader opened it. */
export const Shown = Schema.NullOr(Schema.Literals(['part', 'whole']));

/** How a file that has a preview is drawn, or nothing for other files. */
export const FileView = Schema.NullOr(Schema.Literals(['source', 'rendered']));

/** What the diff tells about how it shows a file. */
export const ShownFile = Schema.Struct({
  index: Schema.Int,
  shown: Shown,
  view: FileView,
  opened: LineRanges,
});

const Messages = UiSchema.TaggedEnum({
  Scrolled: { index: Schema.Int },
  /** The reader stopped scrolling here. */
  StoppedAt: { place: ReadingPlace },
  /** The reader left the end of the diff, where these files were on screen. */
  PassedEnd: { files: Schema.Array(Schema.Int) },
  ReachedChange: { index: Schema.Int, line: Schema.Int, removed: Schema.Boolean },
  ChangedClosed: { closed: Schema.Array(Schema.Int) },
  /** How much each file shows, and the new numbers of the lines that can be outside its diff. */
  ChangedShown: { files: Schema.Array(ShownFile) },
  /** Which layout is drawn, at first and after each change. */
  ChangedLayout: { layout: Schema.Literals(['split', 'unified']) },
  StartedCopy: {},
  FailedCopy: {},
  /** Whether there is something to copy. */
  OfferedCopy: { available: Schema.Boolean },
  ToggledWhitespace: { index: Schema.Int },
  /** A press can turn the mark of the whole current file. */
  TurnedFile: { index: Schema.Int },
  /** The review goes on from a file that is viewed already, or that Space just finished. */
  SkippedFile: { index: Schema.Int },
  FoundNoChange: {},
  /** The reader asked for the change after the last one listed (1), or before the first (-1). */
  PassedChanges: { index: Schema.Int, direction: Schema.Literals([1, -1]) },
  PressedEscape: {},
  /** Where the reader was when asked: a line of the new version of a file. */
  LocatedLine: { index: Schema.Int, line: Schema.Int },
  /** What the reader wants to copy with its place, in the version of the review that shows. */
  FoundPlaces: {
    version: Schema.Int,
    places: Schema.Array(Schema.Struct({ index: Schema.Int, covered: Covered })),
  },
  /** The name that the reader asked about, or nothing when there is none where they are. */
  AskedName: { at: Schema.UndefinedOr(NameSpot), wentOn: Schema.Boolean },
  /** Lines were marked, or their marks taken away. `go` says whether to go to the next file. */
  MarkedLines: { picked: Schema.Array(Picked), viewed: Schema.Boolean, go: Schema.Boolean },
  /** The reader wants to comment on the lines that are selected. */
  PressedComment: {},
  /** The text of a comment changed. */
  ChangedComment: { comment: ShownComment, before: Schema.optionalKey(Schema.String) },
  /** A comment was deleted or emptied. It has the text to bring back. */
  DroppedComment: { comment: ShownComment, before: Schema.optionalKey(Schema.String) },
});

/** Files have other numbers in another version, so what a pane reports counts only for its own. */
export const Reported = UiSchema.TaggedEnum({
  Reported: { version: Schema.Int, message: Messages },
});

type Given = typeof Props.Type;

const isSameSearch = (a?: typeof Search.Type, b?: typeof Search.Type) => {
  const isSameMatch = a?.row === b?.row && a?.nth === b?.nth;

  return isSameMatch && a?.query === b?.query && a?.lines === b?.lines;
};

const isSameList = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((index, place) => index === b[place]);

/** Whether the reader has viewed the same as before. */
const isSameMarks = (a: Given, b: Given) => {
  const isSame = a.viewed === b.viewed && a.parts === b.parts;
  const isAsRead = a.changed === b.changed && a.cleared === b.cleared;

  return isSame && isAsRead && isSameList(a.finishing, b.finishing);
};

type Send = (message: typeof Messages.Type) => void;

const reportTo = (send: Send, version: number, putOff: (index?: number) => void) => ({
  putOff,
  active: (index: number) => {
    send(Messages.Scrolled({ index }));
  },
  passedEnd: (files: readonly number[]) => {
    send(Messages.PassedEnd({ files }));
  },
  stopped: (place: ReadingPlace) => {
    send(Messages.StoppedAt({ place }));
  },
  reached: (index: number, line: number, removed: boolean) => {
    send(Messages.ReachedChange({ index, line, removed }));
  },
  closed: (closed: readonly number[]) => {
    send(Messages.ChangedClosed({ closed }));
  },
  shown: (
    now: ReadonlyMap<
      number,
      {
        readonly shown?: 'part' | 'whole';
        readonly view?: 'source' | 'rendered';
        readonly opened: typeof LineRanges.Type;
      }
    >,
  ) => {
    const changed = Array.from(now, ([index, { shown = null, view = null, opened }]) => ({
      index,
      shown,
      view,
      opened,
    }));

    send(Messages.ChangedShown({ files: changed }));
  },
  layout: (drawn: 'split' | 'unified') => {
    send(Messages.ChangedLayout({ layout: drawn }));
  },
  copying: (step: 'started' | 'failed') => {
    const message = step === 'started' ? Messages.StartedCopy() : Messages.FailedCopy();

    send(message);
  },
  offering: (available: boolean) => {
    send(Messages.OfferedCopy({ available }));
  },
  whitespace: (index: number) => {
    send(Messages.ToggledWhitespace({ index }));
  },
  turned: (index: number) => {
    send(Messages.TurnedFile({ index }));
  },
  skipped: (index: number) => {
    send(Messages.SkippedFile({ index }));
  },
  unchanged: () => {
    send(Messages.FoundNoChange());
  },
  passed: (index: number, direction: 1 | -1) => {
    send(Messages.PassedChanges({ index, direction }));
  },
  escaped: () => {
    send(Messages.PressedEscape());
  },
  located: (index: number, line: number) => {
    send(Messages.LocatedLine({ index, line }));
  },
  placed: (places: readonly Asked[]) => {
    send(Messages.FoundPlaces({ version, places }));
  },
  named: (at: typeof NameSpot.Type | undefined, wentOn: boolean) => {
    send(Messages.AskedName({ at, wentOn }));
  },
  lines: (picked: readonly (typeof Picked.Type)[], marked: boolean, go: boolean) => {
    send(Messages.MarkedLines({ picked, viewed: marked, go }));
  },
  pressedComment: () => {
    send(Messages.PressedComment());
  },
  commented: (comment: typeof ShownComment.Type, before?: string) => {
    send(Messages.ChangedComment({ comment, ...(before !== undefined && { before }) }));
  },
  uncommented: (comment: typeof ShownComment.Type, before: string) => {
    send(Messages.DroppedComment({ comment, before }));
  },
});

const stopEvent = (event: Event) => {
  event.preventDefault();
  event.stopPropagation();
};

type Named = typeof NamePlace.Type | undefined;

const samePlace = (index: number) => index;

const wayOf = (direction: number) => (direction > 0 ? 1 : -1);

/** Draws one version of the review in a pane of its own. */
const drawReview = (
  node: HTMLElement,
  readers: ReturnType<typeof readersFor>,
  given: Given,
  report: ReturnType<typeof reportTo>,
  /** Whether this review was not on screen before, so that it fades in. */
  opens: boolean,
  kept?: KeptReview,
  /** What to go on from instead, at the file that the review starts at. */
  back?: KeptReview,
) => {
  const { files, sequence, version } = given;
  const pane = document.createElement('div');

  pane.className = 'reviewPane';
  pane.toggleAttribute('data-waiting', kept !== undefined);
  pane.toggleAttribute('data-opening', opens);
  node.append(pane);

  let performed = startsAtLine(given) && !kept ? undefined : sequence;
  let marked: Named;
  let searched: typeof Search.Type | undefined;
  let { listed: arranged, leftFor = [], comments } = given;
  let marks = given;
  let { newer, updated, line, noteId } = given;
  const { startsAt } = given;
  const isMoving = kept !== undefined && startsAt !== undefined;

  const atFirst = isMoving
    ? { ...kept, place: undefined, picked: undefined, lost: undefined, alone: [] }
    : kept;

  const older = back ?? atFirst;

  const view = viewport(pane, files, readers, report, {
    ...given,
    ...(older && { kept: older }),
  });

  if (isMoving && !back) {
    view.first(startsAt);
  }

  const fadeIn = () => pane.toggleAttribute('data-opening', false);

  // A review that goes on from a kept place fades in when it shows.
  if (opens && !kept) {
    view.drawn().then(fadeIn).catch(reportError);
  }

  const stops = watchStops(pane, () => {
    const place = given.aside === true ? undefined : placeToSave(view.keep(false), files);

    if (place) {
      report.stopped(place);
    }
  });

  const perform = {
    visit: view.visit,
    open: (index: number) => {
      view.open(index);
      view.visit(index);
    },
    pick: view.pick,
    file: view.turnFile,
    part: view.part,
    select: view.toggleLines,
    step: (direction: number) => {
      view.step(wayOf(direction));
      view.names.forget();
    },
    first: view.first,
    last: view.last,
    match: view.match,
    line: (index: number) => {
      if (line) {
        view.line(index, line);
      }
    },
    leave: (index: number) => {
      view.remember();
      perform.line(index);
    },
    leaveForMatch: () => {
      view.remember();
      view.match();
    },
    leaveForFile: (index: number) => {
      view.remember();
      view.visit(index);
    },
    center: view.center,
    half: (direction: number) => {
      view.half(wayOf(direction));
    },
    end: (direction: number) => {
      view.toEnd(wayOf(direction));
    },
    leaveForEnd: (direction: number) => {
      view.remember();
      perform.end(direction);
    },
    return: view.goBack,
    toggle: view.toggle,
    turnWhole: view.turnWhole,
    turnView: view.turnView,
    collapseAll: () => {
      view.foldAll(true);
    },
    expandAll: () => {
      view.foldAll(false);
    },
    copy: view.copy,
    copyPlace: view.copyPlace,
    fileComment: view.fileComment,
    showNote: (index: number) => {
      if (noteId !== undefined) {
        view.showNote(index, noteId);
      }
    },
    leaveNote: (index: number) => {
      view.remember();
      perform.showNote(index);
    },
    comment: () => {
      view.comment();
    },
    name: view.names.ask,
    locate: view.locate,
  };

  return {
    version,
    follow: (next: Given) => {
      ({ line, noteId } = next);

      if (!isSameSearch(next.search, searched)) {
        searched = next.search;
        view.search(searched);
        view.names.follow(searched);
      }

      if (!Equal.equals(next.named, marked)) {
        marked = next.named;
        view.names.mark(marked);
      }

      if (!isSameList(next.listed, arranged)) {
        arranged = next.listed;
        view.arrange(arranged, next.leftFor ?? []);
      }

      if (next.leftFor && !isSameList(next.leftFor, leftFor)) {
        ({ leftFor } = next);
        view.forgetLeft(leftFor);
      }

      view.stay(next.stays === true);
      view.choose(next);
      view.saveWith(next.commentKey);
      view.hide(next);

      if (!isSameMarks(next, marks)) {
        marks = next;
        view.mark(next);
      }

      if (next.comments !== comments) {
        ({ comments } = next);
        view.showComments(comments);
      }

      if (next.newer !== newer || next.updated !== updated) {
        ({ newer, updated } = next);
        view.sayStates(next);
      }

      if (next.sequence !== performed) {
        perform[next.act](next.target);
        stops.wait();
      }

      performed = next.sequence;
    },
    /** Says what a newer version goes on from. */
    leave: (next: Given): KeptReview => {
      // Its files have other numbers than those in the menu now.
      pane.addEventListener('contextmenu', stopEvent, { capture: true });
      pane.toggleAttribute('data-leaving', true);
      const same = sameFiles(files, next.files);
      // A file that is done now is out of the diff, although the review still has it.
      const shown = { now: stillListed(same, next.listed) };
      const near = (index: number) => nearestNow(shown, arranged, index) ?? next.target;

      const seen = view.keep(next.holdsCurrent === true);
      const current = files[seen.picked ?? seen.reached ?? seen.place?.index ?? -1];
      const isOtherDiff = current !== undefined && sameDiff(current, next.files) === undefined;
      const findsChange = next.takesClosest === true && isOtherDiff;

      const left = findsChange ? view.keep(true) : seen;

      const moved = moveKeptAndLost(left, files, next.files, {
        now: same.now,
        near,
        nearIn: (order, index) => nearestNow(same, order, index),
      });

      return next.takesClosest === true ? { ...moved, takesClosest: true, findsChange } : moved;
    },
    keep: (holdsCurrent = false): KeptReview =>
      moveKept(view.keep(holdsCurrent), files, files, { now: samePlace, near: samePlace }),
    ready: view.ready,
    show: () => {
      view.show();
      fadeIn();
    },
    /** What the reader typed that the review did not know of when this version was left. */
    writing: () => view.writing(comments),
    holdPlace: view.holdPlace,
    subject: async (): Promise<Subject | undefined> => {
      const about = await view.subject();

      if (about) {
        const file = files[about.index];

        return file && { file, covered: about.covered };
      }

      const index = view.fallbackFile();
      const file = index === undefined ? undefined : files[index];

      return file && { file };
    },
    comment: ({ file, covered }: Subject) => {
      const index = covered ? sameDiff(file, files) : sameFiles([file], files).now(0);

      // In another diff, the same lines can be other code.
      if (index !== undefined) {
        if (covered) {
          view.comment({ index, covered });
        } else {
          view.fileComment(index);
        }
      }
    },
    attaching: view.attaching,
    findPage: view.findPage,
    write: view.write,
    /** Whether a comment is there, and its file too. */
    hasComment: (id: string) =>
      comments.some((comment) => comment.id === id && commentedFile(comment) !== noFile),
    hasFocus: () => pane.contains(document.activeElement),
    focus: () => {
      pane.querySelector<HTMLElement>('.diff')?.focus({ preventScroll: true });
    },
    close: () => {
      stops.end();
      view.close();
      pane.remove();
    },
  };
};

export const RenderDiff = Mount.makeStream(
  'RenderDiff',
  { args: props },
  (node: HTMLElement, first, changes) =>
    Stream.callback<typeof Reported.Type, never, Pages>(
      Effect.fnUntraced(function* (queue) {
        const pages = yield* Pages;
        // Ends what is asked once nothing answers any more, such as for a file that is picked late.
        const closed = yield* Effect.abortSignal;
        const requests = yield* Queue.unbounded<Effect.Effect<void>>();
        const batches = yield* Queue.unbounded<Effect.Effect<unknown>>();

        const left = fileLeft();

        const drawVersion = (given: Given, putOff: (file?: Subject) => void, kept?: KeptReview) => {
          const { version } = given;
          const source = pages.at?.(version) ?? pages;

          const send: Send = (message) => {
            Queue.offerUnsafe(queue, Reported.Reported({ version, message }));
          };

          const readers = readersFor(
            source,
            (request) => {
              Queue.offerUnsafe(requests, Effect.provideService(request, Pages, source));
            },
            (batch) => {
              Queue.offerUnsafe(batches, Effect.provideService(batch, Pages, source));
            },
            closed,
          );

          const drawn = drawReview(
            node,
            readers,
            given,
            reportTo(send, given.version, (index) => {
              const file = index === undefined ? undefined : given.files[index];

              if (file) {
                putOff({ file });
              } else {
                putOff();
              }
            }),
            // A file beside the diff opens at once.
            given === first && given.aside !== true,
            kept,
            kept && left.backTo(given, kept),
          );

          return {
            ...drawn,
            leave: (next: Given) => {
              left.leave(given, drawn.keep(next.holdsCurrent === true), next);

              return drawn.leave(next);
            },
          };
        };

        let latest = first;
        const versions = swapVersions(drawVersion, first, placeBefore(first));

        if (startsAtLine(first) || first.named) {
          versions.follow(first);
        }

        const follow = (next: Given) =>
          Effect.sync(() => {
            latest = next;
            versions.follow(next);
          });

        const stopWatching = watchPlace(node, () => {
          const shown = asideOf(latest);

          if (shown) {
            leavePlace(shown, versions.keep());
          }
        });

        const leave = async () => {
          const shown = asideOf(latest);
          const coming = versions.attaching();

          stopWatching();

          if (shown) {
            // The pane is out of the page, so only what the reader last saw says the place.
            leavePlace(shown, { ...versions.keep(), place: leftPlace(shown)?.place });
          }

          versions.close();
          await coming;
        };

        yield* Stream.fromQueue(requests).pipe(
          Stream.mapEffect((request) => request, { concurrency: 8 }),
          Stream.runDrain,
          Effect.forkScoped,
        );

        yield* Stream.fromQueue(batches).pipe(
          Stream.mapEffect((batch) => batch, { concurrency: 4 }),
          Stream.runDrain,
          Effect.forkScoped,
        );

        // After what answers, so that files that are on their way still arrive when this ends.
        yield* Effect.addFinalizer(() => Effect.promise(leave));

        yield* Stream.runForEach(changes, follow).pipe(Effect.forkScoped);
      }),
    ),
);

/**
 * A comment that the reader starts or writes in an older version counts too, although its lines have
 * other numbers.
 */
const commentNow = (
  { comments }: Pick<typeof Props.Type, 'comments'>,
  message: typeof Messages.Type,
): typeof Messages.Type | undefined => {
  if (Messages.guards.PressedComment(message)) {
    return message;
  }

  if (!('comment' in message)) {
    return undefined;
  }

  const { id, text } = message.comment;
  const known = comments.find((comment) => comment.id === id);

  return { ...message, comment: { ...(known ?? { ...message.comment, index: noFile }), text } };
};

export const DiffView = Html.component({
  name: 'DiffView',
  props: Props,
  model: Schema.Null,
  message: Reported,
  events: Messages,
}).make({
  init: () => null,
  update: {
    Reported: (context, { version, message }) => {
      const now = version === context.props.version ? message : commentNow(context.props, message);

      return now ? context.emit(now) : context.model;
    },
  },
  view: (h) => h.div.class('reviewPanes').onMount(RenderDiff(h.props)),
});
