import { Clock, Effect, Layer, Option, Queue, Scope, Exit, Semaphore } from 'effect';
import type { FileSystem } from 'effect';
import { NetAddress } from 'effect/net';
import type { ChildProcessSpawner } from 'effect/process';
import { RpcSerialization, RpcServer } from 'effect/rpc';
import { SocketServer } from 'effect/socket';
import type { Socket } from 'effect/socket';

import { savedChoices } from '../core/choices/file.ts';
import type { Folders } from '../core/choices/file.ts';
import { startEditor } from '../core/editor/start.ts';
import { readReview } from '../core/git/git.ts';
import { countLines } from '../core/lineRanges.ts';
import { Reviews, ReviewError } from '../core/review.ts';
import type { FileLine, Mark, Part } from '../core/review.ts';
import { savedViewed } from '../core/viewed/file.ts';
import { keyOf, readViewed } from '../core/viewed/viewed.ts';
import type { MarkedFile, NewMark } from '../core/viewed/viewed.ts';

export type Connect = (socket: Effect.Effect<Socket.Socket>) => void;

type OpenReview = Effect.Success<ReturnType<typeof readReview>>;

interface Session {
  readonly scope: Scope.Closeable;
  readonly review: OpenReview;
  readonly opened: number;
}

interface ReadMarks {
  readonly viewed: number[];
  readonly parts: (typeof Part.Type)[];
  readonly changed: number[];
}

const markedFile = ({ path, status }: OpenReview['files'][number]): MarkedFile => ({
  path,
  deleted: status === 'D',
});

const addMark = (
  marks: ReadMarks,
  index: number,
  { viewed, changed, lines, left }: ReturnType<typeof readViewed>,
) => {
  if (viewed) {
    marks.viewed.push(index);
  } else if (countLines(lines) > 0) {
    marks.parts.push({ index, lines, left });
  }

  if (changed) {
    marks.changed.push(index);
  }
};

const reviewGone = Effect.fail(new ReviewError({ message: 'Reload the review.' }));

export const host = Effect.fn('host')(function* (
  root: string,
  folders: Folders,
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

  const lifetime = yield* Effect.scope;

  const sessions = new Map<number, Session>();

  const choices = savedChoices(folders);
  const viewed = savedViewed(folders.data);
  /** Held by a save of marks. A reload waits for it, and so does deleting the snapshot it reads. */
  const saving = Semaphore.makeUnsafe(1);

  const readMarks = Effect.fn('readMarks')(function* (review: OpenReview) {
    const { saved, problem } = yield* saving.withPermit(viewed.open(review.place));
    const known = new Map(saved.files.map((file) => [keyOf(file), file]));
    const marks: ReadMarks = { viewed: [], parts: [], changed: [] };
    let unread = problem;

    for (const [index, listed] of review.files.entries()) {
      const file = known.get(keyOf(markedFile(listed)));

      if (file) {
        const now = yield* Effect.option(review.readChanges(index));

        if (Option.isNone(now)) {
          unread ??= 'Lagotto could not check every viewed file. Reload to try again.';
        } else {
          addMark(marks, index, readViewed(file, now.value));
        }
      }
    }

    yield* Effect.forkIn(viewed.forgetOld, lifetime);

    return { ...marks, ...(unread === undefined ? {} : { problem: unread }) };
  });

  const saveMarks = Effect.fn('saveMarks')(function* (
    { review, opened }: Session,
    marks: readonly (typeof Mark.Type)[],
  ) {
    const all: NewMark[] = [];

    for (const mark of marks) {
      const file = review.files[mark.index];

      if (!file) {
        return yield* new ReviewError({ message: 'Unknown file.' });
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

    return yield* viewed.save(review.place, all, opened);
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

  yield* Effect.forkIn(choices.moveSettings, lifetime);

  const reloads = new Map<number, Semaphore.Semaphore>();

  const clear = Effect.fn('clear')(function* (id: number) {
    const previous = sessions.get(id);

    sessions.delete(id);

    if (previous) {
      yield* saving.withPermit(Effect.void);
      yield* Scope.close(previous.scope, Exit.void);
    }
  });

  const disconnect = (id: number) => {
    reloads.delete(id);

    return Effect.uninterruptible(clear(id));
  };

  const handlers = Reviews.toLayer({
    readReview: (_, { client }) => {
      const gate = reloads.get(client.id) ?? Semaphore.makeUnsafe(1);

      reloads.set(client.id, gate);

      const reload = Effect.fnUntraced(function* (restore: typeof Effect.interruptible) {
        yield* clear(client.id);

        if (reloads.get(client.id) !== gate) {
          return yield* Effect.interrupt;
        }

        const scope = yield* Scope.fork(lifetime);

        const opened = yield* Clock.currentTimeMillis;

        const review = yield* restore(Scope.provide(readReview(root), scope)).pipe(
          Effect.onError(() => Scope.close(scope, Exit.void)),
        );

        const marks = yield* restore(readMarks(review)).pipe(
          Effect.onError(() => Scope.close(scope, Exit.void)),
        );

        if (reloads.get(client.id) !== gate) {
          yield* Scope.close(scope, Exit.void);

          return yield* Effect.interrupt;
        }

        sessions.set(client.id, { scope, review, opened });
        yield* Effect.forkIn(choices.remember(review.repository), lifetime);

        const { branch, base, files, lagottoFile } = review;
        const file = lagottoFile === undefined ? {} : { lagottoFile };

        return { review: { branch, base, files, ...file }, marks };
      });

      return gate.withPermit(Effect.uninterruptibleMask(reload));
    },
    readChoices: (_, { client }) => choices.read(sessions.get(client.id)?.review.repository),
    saveChoices: ({ changes }, { client }) =>
      choices.save(changes, sessions.get(client.id)?.review.repository),
    saveMarks: ({ marks }, { client }) => {
      const session = sessions.get(client.id);

      // Reloading the page right after a mark must not stop the save.
      return session
        ? Effect.uninterruptible(saving.withPermit(saveMarks(session, marks)))
        : reviewGone;
    },
    readBase: ({ index }, { client }) =>
      sessions.get(client.id)?.review.readBase(index) ?? reviewGone,
    readOldFile: ({ index }, { client }) =>
      sessions.get(client.id)?.review.readOldFile(index) ?? reviewGone,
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
    searchText: ({ query, ...where }, { client }) =>
      sessions.get(client.id)?.review.searchText(query, where) ?? reviewGone,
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
