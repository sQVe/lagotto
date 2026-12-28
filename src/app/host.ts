import { Effect, Exit, Layer, Option, Queue, Schema, Scope, Semaphore, Struct } from 'effect';
import type { FileSystem } from 'effect';
import { NetAddress } from 'effect/net';
import type { ChildProcessSpawner } from 'effect/process';
import { RpcSerialization, RpcServer } from 'effect/rpc';
import { SocketServer } from 'effect/socket';
import type { Socket } from 'effect/socket';

import { attachFile, readAttachment } from '../core/attachments/file.ts';
import type { PickedBase } from '../core/bases.ts';
import { savedChoices } from '../core/choices/file.ts';
import type { Folders } from '../core/choices/file.ts';
import type { SavedComment } from '../core/comments/comments.ts';
import { showComment } from '../core/comments/comments.ts';
import { savedComments } from '../core/comments/file.ts';
import { codeAt, quoteLines } from '../core/comments/quotes.ts';
import { startEditor } from '../core/editor/start.ts';
import { findProject } from '../core/git/worktrees/project.ts';
import { savedLoads } from '../core/loads/file.ts';
import { savedReviews } from '../core/openedReviews.ts';
import { savedPlaces } from '../core/places.ts';
import { Reviews, ReviewError } from '../core/review.ts';
import type {
  Comment,
  CommentCode,
  FileLine,
  LinesComment,
  Mark,
  PreviousMarks,
  Placed,
  ShownComment,
} from '../core/review.ts';
import type { T3 } from '../core/t3/t3.ts';
import { savedViewed } from '../core/viewed/file.ts';
import type { PlacedFile } from '../core/viewed/queue.ts';
import { ChosenBase } from '../core/viewed/viewed.ts';
import type { NewMark } from '../core/viewed/viewed.ts';
import { branchLists } from './branchLists.ts';
import { filesLeft } from './filesLeft.ts';
import { loadedReviews } from './loadedReviews.ts';
import type { Loaded, OpenReview } from './loadedReviews.ts';
import { openedLast, withoutRemoved } from './openedLast.ts';
import { openings } from './openings.ts';
import { matchSteps, compareMarks, markedFile, readQueue, renamedFiles } from './reviewMarks.ts';
import { openSinceView } from './since/view.ts';
import type { SinceView } from './since/view.ts';
import { withT3 } from './t3/withT3.ts';

export type Connect = (socket: Effect.Effect<Socket.Socket>) => void;

/** What a desktop has to let the reader point at a folder. The page cannot name one by itself. */
export interface FolderPicker {
  /** Asks the reader for a folder. */
  readonly pick: Effect.Effect<string | undefined>;
  /** Whether the reader dropped this folder on the window. */
  readonly isDropped: (folder: string) => Effect.Effect<boolean>;
}

interface Session {
  readonly loaded: Loaded;
  /** What the window shows, which is the comparison when there is one. */
  readonly review: OpenReview;
  readonly since?: SinceView & { readonly scope: Scope.Closeable };
}

/** The file that a comment is in, also after a rename, or nothing when it has left the diff. */
const fileOf = ({ about }: SavedComment, files: OpenReview['files']) => {
  if (about.kind === 'review') {
    return undefined;
  }

  const { path, from: first } = about;
  const isOld = about.kind === 'lines' && about.quotes.at(-1)?.side === 'old';
  const named = files.flatMap((file, index) => (file.path === path ? { file, index } : []));
  // A file that Git stopped tracking is listed twice, as deleted and as new.
  const version = named.find(({ file }) => (file.status === 'D') === isOld);
  const found = (version ?? named[0])?.index;

  if (found !== undefined) {
    return found;
  }

  const names = new Set([path, first]);
  const renamed = files.findIndex(({ from }) => from !== undefined && names.has(from));
  const index = renamed === -1 ? files.findIndex((file) => file.path === first) : renamed;

  return index === -1 ? undefined : index;
};

const namesOf = ({ path, from }: OpenReview['files'][number]) => ({
  path,
  ...(from === undefined ? {} : { from }),
});

/** What a comment without lines is about, or nothing when its file is unknown. */
const aboutWhole = (
  comment: Exclude<typeof Comment.Type, typeof LinesComment.Type>,
  files: OpenReview['files'],
): SavedComment['about'] | undefined => {
  if (comment.kind === 'review') {
    return { kind: 'review' };
  }

  const file = files[comment.index];

  return file && { kind: 'file', ...namesOf(file) };
};

const isSameBase = Schema.toEquivalence(Schema.UndefinedOr(ChosenBase));

/** Another branch can be checked out after the pick. Git calls HEAD that when it is on none. */
const isPickedFor = (
  picked: typeof PickedBase.Type,
  { branch, repository }: OpenReview['place'] & Pick<OpenReview, 'repository'>,
) => {
  const name = branch === '' ? 'HEAD' : branch.replace(/^refs\/heads\//u, '');

  return picked.branch === name && picked.repository === repository;
};

/** Finds the branch to compare with: the one asked for, or else the one last chosen. */
const askBase = (
  { branch }: OpenReview['place'],
  last: ChosenBase | undefined,
  name: string | null | undefined,
) => {
  // A branch that is checked out after it was picked would hide all its own commits.
  const isItself = branch === 'refs/heads/' + name;

  if (name === undefined || isItself) {
    return last;
  }

  if (name === null) {
    return last && { ...last, isOff: true as const };
  }

  if (last?.name === name) {
    return Struct.omit(last, ['isOff']);
  }

  return { name, ...(last ? { before: last } : {}) };
};

const unknownFile = Effect.fail(new ReviewError({ message: 'Unknown file.' }));
const reviewGone = Effect.fail(new ReviewError({ message: 'Reload the review.' }));

export const host = Effect.fn('host')(function* (
  /** The folder that the reader named. Without one, the last review opens. */
  root: string | undefined,
  folders: Folders,
  /** Whether this run is only for a trial, and must not change where the reader left. */
  isTrial?: boolean,
  /** Nothing in a browser, which cannot say where a folder is. */
  picker?: FolderPicker,
  t3?: T3,
): Effect.fn.Return<
  Connect,
  never,
  Scope.Scope | FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
> {
  const pending = yield* Queue.unbounded<Effect.Effect<Socket.Socket>>();

  const server = Layer.succeed(SocketServer.SocketServer)({
    address: NetAddress.unixPathAddress('lagotto'),
    run: (handle) =>
      Effect.forever(
        Effect.gen(function* () {
          const acquire = yield* Queue.take(pending);
          const socket = yield* acquire;

          yield* Effect.forkScoped(handle(socket));
        }),
      ).pipe(Effect.scoped),
  });

  /** Ends after the server, because the saves that the server waits for still read a snapshot. */
  const lifetime = yield* Scope.fork(yield* Effect.scope);

  const sessions = new Map<number, Session>();

  const choices = savedChoices(folders);
  const viewed = savedViewed(folders.data);
  const comments = savedComments(folders.data);
  const loads = savedLoads(folders.data);
  const visits = savedReviews(folders.data, isTrial === true);
  const leftPlaces = savedPlaces(folders.data, isTrial === true);
  const reviews = loadedReviews(loads, lifetime);
  /** What each comment of a branch is about, so that one that was deleted by mistake can come back. */
  const quotedByPlace = new Map<string, Map<string, SavedComment>>();

  const quotedIn = ({ repository, branch }: OpenReview['place']) => {
    const key = JSON.stringify([repository, branch]);
    const quoted = quotedByPlace.get(key) ?? new Map<string, SavedComment>();

    quotedByPlace.set(key, quoted);

    return quoted;
  };

  /** Held by a save. A reload waits for it, and so does deleting the snapshot that it reads. */
  const saving = Semaphore.makeUnsafe(1);

  const readMarks = Effect.fn('readMarks')(function* (review: OpenReview) {
    const { saved, problem } = yield* saving.withPermit(viewed.open(review.place));
    const { marks, isComplete } = yield* compareMarks(review, saved);
    const { returned, ...rest } = marks;
    const queue = readQueue(review, saved, returned);

    const unread =
      problem ??
      (isComplete ? undefined : 'Lagotto could not check every viewed file. Reload to try again.');

    return { ...rest, queue, ...(unread === undefined ? {} : { problem: unread }) };
  });

  /** Remembers the base of a review that was read, or forgets one that is of no use any more. */
  const saveBase = Effect.fn('saveBase')(function* (
    { place, remembered }: OpenReview,
    /** The one that was saved when the review started to load. */
    before: ChosenBase | undefined,
    /** The branch that the reader picked, if this load is about one. */
    picked: string | null | undefined,
  ) {
    const { saved } = yield* viewed.open(place);

    if (!isSameBase(remembered, saved.base)) {
      const base: ChosenBase | undefined = remembered;
      // One that was put aside, or kept because the pick was refused, must not replace what another window chose meanwhile.
      const isPicked = base !== undefined && base.name === picked;
      const isChosen = isPicked && base.isOff !== true;

      yield* viewed.saveBase(place, remembered, (now) => isChosen || isSameBase(now, before));
    }
  });

  /** Finds the base for one load, and remembers it once that is on screen. */
  const askFor = (picked: typeof PickedBase.Type | undefined) => {
    let before: ChosenBase | undefined;
    let name: string | null | undefined;

    const ask = Effect.fnUntraced(function* (place: OpenReview['place'], repository: string) {
      const { saved } = yield* saving.withPermit(viewed.open(place));

      before = saved.base;
      name = picked && isPickedFor(picked, { ...place, repository }) ? picked.name : undefined;

      return askBase(place, before, name);
    });

    /** Answers with what went wrong. */
    const save = (review: OpenReview) =>
      Effect.suspend(() => saving.withPermit(saveBase(review, before, name))).pipe(
        Effect.match({ onSuccess: () => undefined, onFailure: ({ message }) => message }),
      );

    return { ask, save };
  };

  const saveMarks = Effect.fn('saveMarks')(function* (
    { review, opened }: Loaded,
    marks: readonly (typeof Mark.Type)[],
    moved: readonly (typeof Placed.Type)[],
  ) {
    const all: NewMark[] = [];
    const places: PlacedFile[] = [];

    for (const { index, ...placed } of moved) {
      const file = review.files[index];

      if (!file) {
        return yield* unknownFile;
      }

      const reading = review.readChanges(index);
      // Only clearing cannot do without them.
      const isCleared = placed.place === 'cleared';
      const read = isCleared ? Option.some(yield* reading) : yield* Effect.option(reading);

      places.push({ ...markedFile(file), ...placed, changes: Option.getOrUndefined(read) });
    }

    for (const mark of marks) {
      const file = review.files[mark.index];

      if (!file) {
        return yield* unknownFile;
      }

      const { index, viewed: adding, lines, quiet } = mark;
      const shown = quiet === true ? file.quiet?.shown : undefined;
      const reading = review.readChanges(index);
      const isCleared = !adding && !lines;
      // Clearing a mark must still work if we can't read the file's changes.
      const read = isCleared ? yield* Effect.option(reading) : Option.some(yield* reading);
      const changes = Option.getOrUndefined(read);

      all.push({ ...markedFile(file), viewed: adding, changes, lines, shown });
    }

    const touched = new Set([...marks, ...moved].map(({ index }) => review.files[index]?.path));
    const renamed = renamedFiles(review.files).filter(({ path }) => touched.has(path));

    return yield* viewed.save(review.place, { marks: all, places, renamed }, opened);
  });

  const openInEditor = Effect.fn('openInEditor')(function* (
    { review }: Session,
    { index, line }: typeof FileLine.Type,
  ) {
    const file = review.files[index];

    if (!file) {
      return yield* new ReviewError({ message: 'Unknown file.' });
    }

    const saved = yield* choices.read(review.repository);
    const { editor: command } = saved.choices;

    return yield* startEditor({ command, root: review.root, path: file.path, line });
  });

  const readComments = Effect.fn('readComments')(function* ({
    place,
    files,
    ...review
  }: OpenReview) {
    const quoted = quotedIn(place);
    const { saved, problem } = yield* saving.withPermit(comments.open(place));
    const ids = new Set(saved.comments.map(({ id }) => id));
    const others = Array.from(quoted.values()).filter(({ id }) => !ids.has(id));
    const all = [...saved.comments, ...others];
    const byFile = Map.groupBy(all, (comment) => fileOf(comment, files));
    const placed = new Map<string, typeof ShownComment.Type>();
    let unread = problem;

    for (const [index, some] of byFile) {
      const hasLines = some.some(({ about }) => about.kind === 'lines');

      const versions =
        index !== undefined && hasLines
          ? yield* Effect.option(review.readVersions(index))
          : undefined;

      if (versions && Option.isNone(versions)) {
        unread ??= 'Lagotto could not check the lines of every comment. Reload to try again.';
      }

      for (const comment of some) {
        quoted.set(comment.id, comment);
        const found = versions && Option.getOrUndefined(versions);

        placed.set(comment.id, showComment(comment, index, found));
      }
    }

    // The page puts a deleted comment back by the order they were written, not by their files.
    const inOrder = all.flatMap(({ id }) => placed.get(id) ?? []);
    const shown = inOrder.filter(({ id }) => ids.has(id));
    const unsaved = inOrder.filter(({ id }) => !ids.has(id));

    return {
      shown,
      ...(unsaved.length > 0 && { unsaved }),
      ...(unread === undefined ? {} : { problem: unread }),
    };
  });

  const quote = Effect.fn('quote')(function* (
    { files, place, ...review }: OpenReview,
    index: number,
    some: readonly (typeof LinesComment.Type)[],
  ) {
    const file = files[index];
    const quoted = quotedIn(place);
    const versions = yield* review.readVersions(index);
    let isComplete = true;

    for (const { id, lines, under, characters, text } of some) {
      const quotes = quoteLines(versions, lines, under, characters);

      if (file && quotes.length > 0) {
        quoted.set(id, { id, text, about: { kind: 'lines', ...namesOf(file), quotes } });
      } else {
        isComplete = false;
      }
    }

    return isComplete;
  });

  const saveComments = Effect.fn('saveComments')(function* (
    { review }: Session,
    changes: readonly (typeof Comment.Type)[],
  ) {
    const quoted = quotedIn(review.place);

    const quoteOf = ({ id, target = id }: typeof Comment.Type) =>
      quoted.get(target) ?? quoted.get(id);

    const unknown = changes.filter((change) => !quoteOf(change) && change.text.trim() !== '');
    const onLines = unknown.filter((comment) => comment.kind === 'lines');
    const byFile = Map.groupBy(onLines, ({ index }) => index);

    let isComplete = true;

    for (const comment of unknown) {
      if (comment.kind !== 'lines') {
        const { id, text } = comment;
        const about = aboutWhole(comment, review.files);

        if (about) {
          quoted.set(id, { id, text, about });
        } else {
          isComplete = false;
        }
      }
    }

    for (const [index, some] of byFile) {
      const isQuoted = yield* Effect.orElseSucceed(quote(review, index, some), () => false);

      isComplete &&= isQuoted;
    }

    const known = changes.flatMap((change) => {
      const { id, target = id, text, before, split, prior } = change;
      const comment = quoteOf(change);

      return comment ? [{ ...comment, id: target, editor: id, text, before, split, prior }] : [];
    });

    // One comment that cannot be saved must not hold back the others.
    const saved = yield* comments.save(review.place, known);

    for (const { id, target } of saved) {
      const comment = quoted.get(id);

      if (comment && !quoted.has(target)) {
        quoted.set(target, { ...comment, id: target });
      }
    }

    if (!isComplete) {
      return yield* new ReviewError({
        message: 'Lagotto could not find what a comment is about, so it is not saved.',
      });
    }

    return saved;
  });

  const readCommentCode = Effect.fn('readCommentCode')(function* (
    { review }: Session,
    some: readonly (typeof LinesComment.Type)[],
  ) {
    const readFile = Effect.fnUntraced(
      function* ([index, own]: readonly [number, readonly (typeof LinesComment.Type)[]]) {
        const versions = yield* review.readVersions(index);

        const found: (typeof CommentCode.Type)[] = [];

        for (const { id, lines } of own) {
          found.push({ id, code: codeAt(versions, lines) });
        }

        return found;
      },
      // One file that cannot be read must not hold back the others.
      Effect.orElseSucceed((): (typeof CommentCode.Type)[] => []),
    );

    const byFile = Map.groupBy(some, ({ index }) => index);
    const read = yield* Effect.forEach(byFile, readFile, { concurrency: 8 });

    return read.flat();
  });

  yield* Effect.forkIn(choices.moveSettings, lifetime);

  const listedVisits = withoutRemoved(visits, choices);
  const opening = openings(root, listedVisits, choices);
  const countLeft = filesLeft({ opening, viewed, choices });
  const findBranches = branchLists({ opening, visits, comments, choices });
  const reloads = new Map<number, Semaphore.Semaphore>();

  const clear = Effect.fn('clear')(function* (id: number) {
    const previous = sessions.get(id);

    sessions.delete(id);

    if (previous) {
      yield* saving.withPermit(Effect.void);

      if (previous.since) {
        yield* Scope.close(previous.since.scope, Exit.void);
      }

      yield* reviews.release(previous.loaded);
    }
  });

  const show = Effect.fn('show')(function* (loaded: Loaded, isSince: boolean) {
    const [marks, commented] = yield* Effect.all([
      readMarks(loaded.review),
      readComments(loaded.review),
    ]);

    if (!isSince) {
      return { session: { loaded, review: loaded.review }, marks, comments: commented };
    }

    const comparison = yield* loaded.comparison;

    if (!comparison) {
      return yield* new ReviewError({ message: 'There are no earlier changes to compare with.' });
    }

    const scope = yield* Scope.fork(lifetime);
    const known = { comments: commented, saved: quotedIn(loaded.review.place), seen: loaded.seen };

    const view = yield* openSinceView(loaded.review, comparison.since, known).pipe(
      Scope.provide(scope),
      Effect.onError(() => Scope.close(scope, Exit.void)),
    );

    return {
      session: { loaded, review: view.review, since: { ...view, scope } },
      marks: view.showMarks(marks),
      comments: view.comments,
      since: comparison.opened,
    };
  });

  const disconnect = (id: number) => {
    reloads.delete(id);

    return Effect.uninterruptible(clear(id));
  };

  /** Shows a review in a window, in place of the one before. */
  const open = <E>(
    client: number,
    acquire: Effect.Effect<
      Loaded,
      E,
      FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
    >,
    view: 'whole' | 'since',
    /** Only for a review that is read. Another view of a loaded one opens nothing. */
    saveBaseOf?: ReturnType<typeof askFor>['save'],
    previous?: typeof PreviousMarks.Type,
  ) => {
    const gate = reloads.get(client) ?? Semaphore.makeUnsafe(1);

    reloads.set(client, gate);

    const reload = Effect.fnUntraced(function* (restore: typeof Effect.interruptible) {
      yield* clear(client);

      if (reloads.get(client) !== gate) {
        return yield* Effect.interrupt;
      }

      const loaded = yield* restore(acquire);

      const {
        session,
        since,
        marks,
        comments: commented,
      } = yield* restore(show(loaded, view === 'since')).pipe(
        Effect.onError(() => reviews.release(loaded)),
      );

      sessions.set(client, session);

      if (reloads.get(client) !== gate) {
        yield* clear(client);

        return yield* Effect.interrupt;
      }

      if (saveBaseOf) {
        opening.wentTo(loaded.review);

        const remembering = visits.remember({
          repository: loaded.review.repository,
          branch: loaded.review.place.branch,
          folder: loaded.review.root,
          opened: loaded.opened,
          state: loaded.held,
        });

        yield* Effect.forkIn(remembering, lifetime);
      }

      const forgetting = Effect.all([viewed.forgetOld, loads.forgetOld]);

      yield* Effect.forkIn(choices.remember(session.review.repository), lifetime);
      yield* Effect.forkIn(forgetting, lifetime);

      const review = {
        id: loaded.id,
        session: client,
        folder: loaded.review.root,
        repository: loaded.review.repository,
        ...(since === undefined ? {} : { since }),
        ...Struct.pick(session.review, [
          'branch',
          'base',
          'files',
          'lagottoFile',
          'defaultBase',
          'leftBase',
          'baseNote',
          'namedDefault',
        ]),
      };

      const history = yield* matchSteps(sessions, session.review, previous, view === 'since');

      const place = saveBaseOf && (yield* leftPlaces.find(loaded.review.place));
      const problem = saveBaseOf && (yield* saveBaseOf(loaded.review));

      return {
        review,
        // Marks and base share a file, so why it cannot be read says more than why it is not saved.
        marks: {
          ...(problem === undefined ? {} : { problem }),
          ...marks,
          ...history,
        },
        comments: commented,
        ...(place && { place }),
      };
    });

    return gate.withPermit(Effect.uninterruptibleMask(reload));
  };

  const pickProject = Effect.fn('pickProject')(function* (dropped: string | undefined) {
    const isAllowed =
      dropped === undefined || (yield* picker?.isDropped(dropped) ?? Effect.succeed(false));

    if (!picker || !isAllowed) {
      return yield* new ReviewError({ message: 'Lagotto cannot open a folder here.' });
    }

    const folder = dropped ?? (yield* picker.pick);

    if (folder === undefined) {
      return null;
    }

    const { foldersOf } = yield* visits.read;
    const project = yield* findProject(folder, foldersOf);

    opening.allow(project);

    return project.folder;
  });

  const handlers = Reviews.toLayer({
    findProject: ({ dropped }) => pickProject(dropped),
    findOpened: () => openedLast({ opening, visits: listedVisits, choices, home: folders.home }),
    readReview: ({ folder, base: picked, previous }, { client }) => {
      const { ask, save } = askFor(picked);

      const reading =
        folder === undefined ? opening.openLast(ask) : opening.openFolder(folder, ask);

      return open(client.id, reviews.load(reading), 'whole', save, previous);
    },
    showLoaded: ({ id, view, previous }, { client }) =>
      open(client.id, reviews.share(id), view, undefined, previous),
    findSince: (_, { client }) =>
      Effect.map(sessions.get(client.id)?.loaded.comparison ?? reviewGone, (found) =>
        found
          ? {
              opened: found.opened,
              isCopied: found.isCopied,
              edits: found.since.edits,
              files: found.files,
            }
          : null,
      ),
    noteCopy: ({ comments: copied }, { client }) => {
      const session = sessions.get(client.id);

      return session
        ? Effect.uninterruptible(reviews.noteCopy(session.loaded, copied))
        : reviewGone;
    },
    findBranches: ({ repository }, { client }) => {
      const shown = sessions.get(client.id)?.loaded.review;
      const asked = repository ?? shown?.repository ?? opening.first();

      return asked === undefined ? reviewGone : findBranches(asked, shown);
    },
    findBases: (_, { client }) => sessions.get(client.id)?.review.findBases ?? reviewGone,
    countLeft: ({ folder }) => countLeft(folder),
    findChanges: (_, { client }) =>
      Effect.map(
        sessions.get(client.id)?.review.findChanges ?? reviewGone,
        (found) => found ?? null,
      ),
    readChoices: (_, { client }) => choices.read(sessions.get(client.id)?.review.repository),
    setRemoved: ({ repository, isRemoved }) => choices.setRemoved(repository, isRemoved),
    saveChoices: ({ changes }, { client }) =>
      choices.save(changes, sessions.get(client.id)?.review.repository),
    saveMarks: ({ marks, places = [] }, { client }) => {
      const session = sessions.get(client.id);

      // Reloading the page right after a mark must not stop the save.
      if (!session) {
        return reviewGone;
      }

      const { loaded, since } = session;
      const taken = since ? since.takeMarks(marks, places) : { marks, places };

      return Effect.uninterruptible(
        saving.withPermit(saveMarks(loaded, taken.marks, taken.places)),
      );
    },
    saveComments: ({ comments: changes }, { client }) => {
      const session = sessions.get(client.id);

      return session
        ? Effect.uninterruptible(saving.withPermit(saveComments(session, changes)))
        : reviewGone;
    },
    savePlace: ({ place }, { client }) => {
      const session = sessions.get(client.id);

      return session ? leftPlaces.remember(session.loaded.review.place, place) : reviewGone;
    },
    attachFile: ({ name, bytes }) => attachFile(folders.data, name, bytes),
    readAttachment: ({ path }) => readAttachment(folders.data, path),
    readCommentCode: ({ comments: some }, { client }) => {
      const session = sessions.get(client.id);

      return session ? readCommentCode(session, some) : reviewGone;
    },
    readBase: ({ index }, { client }) =>
      sessions.get(client.id)?.review.readBase(index) ?? reviewGone,
    readOldFile: ({ index, withScopes }, { client }) =>
      sessions.get(client.id)?.review.readOldFile(index, withScopes) ?? reviewGone,
    readHidden: (lines, { client }) =>
      sessions.get(client.id)?.review.readHidden(lines) ?? reviewGone,
    readPicture: ({ index, side }, { client }) =>
      sessions.get(client.id)?.review.readPicture(index, side) ?? reviewGone,
    readPage: ({ index }, { client }) =>
      sessions.get(client.id)?.review.readPage(index) ?? reviewGone,
    readPages: ({ indices }, { client }) =>
      sessions.get(client.id)?.review.readPages(indices) ?? reviewGone,
    openInEditor: (place, { client }) => {
      const session = sessions.get(client.id);

      return session ? openInEditor(session, place) : reviewGone;
    },
    ...withT3(t3),
    searchText: ({ query, ...where }, { client }) =>
      sessions.get(client.id)?.review.searchText(query, where) ?? reviewGone,
    findName: (at, { client }) => sessions.get(client.id)?.review.findName(at) ?? reviewGone,
    findUnchanged: ({ query }, { client }) =>
      sessions.get(client.id)?.review.findUnchanged(query) ?? reviewGone,
    readCode: ({ index, path, lines }, { client }) => {
      const review = sessions.get(client.id)?.review;

      if (!review) {
        return reviewGone;
      }

      const versions =
        index === undefined ? review.readUnchanged(path) : review.readVersions(index);

      return Effect.map(versions, (read) => codeAt(read, lines));
    },
    findRelated: ({ path }, { client }) =>
      sessions.get(client.id)?.review.findRelated(path) ?? reviewGone,
    openUnchanged: ({ path }, { client }) =>
      sessions.get(client.id)?.review.openUnchanged(path) ?? reviewGone,
  });

  const protocol = RpcServer.layerProtocolSocketServer.pipe(
    Layer.provide([server, RpcSerialization.layerJson]),
  );

  const service = RpcServer.layer(Reviews, { onDisconnect: disconnect }).pipe(
    Layer.provide([handlers, protocol]),
  );

  yield* Layer.build(service);

  return (socket) => {
    Queue.offerUnsafe(pending, socket);
  };
});
