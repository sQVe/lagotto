import { Clock, Effect, Layer, Schedule, Schema, Struct } from 'effect';
import { Command } from 'effect/ui';

import { PickedBase } from '../../core/bases.ts';
import {
  Comment,
  LinesComment,
  FileLine,
  NameAt,
  pageBatchLimit,
  PreviousMarks,
  NothingOpen,
  ReadingPlace,
  ReviewError,
  SearchedFiles,
} from '../../core/review.ts';
import { PushedBranch } from '../../core/t3/work.ts';
import { isSendingComment, isStartingComment } from '../DiffView/comments/comments.ts';
import { Pages } from '../DiffView/pageReaders.ts';
import type { PageSource } from '../DiffView/pageReaders.ts';
import { Connections } from '../reload/connections.ts';
import {
  changedChoices,
  changesToSave,
  copiedComments,
  PlaceToCopy,
  Removed,
  ReviewMessage,
} from './definition.ts';
import { nameTime } from './versions/nameTime.ts';

type Client = Effect.Success<Connections['Service']['current']>;

export const explain = (error: unknown): string =>
  error instanceof ReviewError ? error.message : 'Cannot reach the review host. Restart Lagotto.';

export class ReadReview extends Command.Service<ReadReview>()('lagotto/ui/ReadReview', {
  args: { folder: Schema.optionalKey(Schema.String) },
  success: ReviewMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const connections = yield* Connections;

      const findOpened = connections
        .apart((client) => client.findOpened())
        .pipe(
          Effect.timeout('10 seconds'),
          Effect.orElseSucceed(() => ({ reviews: [], now: 0 })),
        );

      return (asked) =>
        connections
          .open(0, (client) =>
            // The host knows the repository, which some choices belong to, once it has read the
            // review.
            Effect.all([client.readReview(asked), client.readChoices()]).pipe(
              Effect.timeout('30 seconds'),
            ),
          )
          .pipe(
            Effect.tap(() => connections.use(0)),
            Effect.matchEffect({
              onSuccess: ([opened, saved]) =>
                Effect.succeed(ReviewMessage.LoadedReview({ ...opened, ...saved })),
              onFailure: (error) =>
                Effect.map(findOpened, (found) =>
                  ReviewMessage.FoundNothing({
                    ...found,
                    ...(!(error instanceof NothingOpen) && { problem: explain(error) }),
                  }),
                ),
            }),
          );
    }),
  );
}

const waitWhile = (isBusy: () => boolean) =>
  Effect.sync(isBusy).pipe(
    Effect.repeat({ while: (busy) => busy, schedule: Schedule.spaced('100 millis') }),
  );

/** A new comment is only known once it has text, and a load would take it away until then. */
const waitForComment = waitWhile(isStartingComment);

/** What is on its way would have no comment to go to, or end up in the next review. */
const waitForSending = waitWhile(isSendingComment);

/** Which edits since an earlier load are on screen, to show those again. */
const EditsOf = Schema.Struct({ branch: Schema.String, base: Schema.String });

/** Asks what was edited since an earlier load. */
const askSince = Effect.fn('askSince')(function* (client: Client) {
  const found = yield* client.findSince();
  const now = yield* Clock.currentTimeMillis;

  return {
    opened: found?.opened ?? 0,
    when: found ? nameTime(found.opened, now) : '',
    isCopied: found?.isCopied ?? false,
    edits: found?.edits ?? 0,
    files: found?.files ?? [],
  };
});

/** A fetch can take long, and the reader can go on reading meanwhile. */
const readNow = Effect.fn('readNow')(
  function* (
    client: Client,
    asked: Parameters<Client['readReview']>[0] & { readonly folder: string },
  ) {
    const opened = yield* client.readReview(asked);

    // The review can be in another project now, which hides other files.
    return {
      ...opened,
      chosen: Struct.omit(yield* client.readChoices(), ['problem', 'settingsProblem']),
    };
  },
  (read, _, { pushed }) => {
    const longest = pushed === undefined ? '30 seconds' : '6 minutes';

    return Effect.timeout(read, longest);
  },
);

/** Reads the whole review, and its edits since an earlier load, before either is shown. */
export const readWithEdits = Effect.fn('readWithEdits')(function* (
  { apart, open }: Connections['Service'],
  version: number,
  { branch, base }: typeof EditsOf.Type,
  asked: Parameters<typeof readNow>[1],
) {
  const openView = (id: string, view: 'since' | 'whole') => {
    const previous = view === 'since' && asked.previous?.edits ? { previous: asked.previous } : {};

    return open(version, (client) =>
      Effect.timeout(client.showLoaded({ id, view, ...previous }), '30 seconds'),
    );
  };

  // A connection holds one view, and the review is there for as long as one of them shows it.
  return yield* apart(
    Effect.fnUntraced(function* (client) {
      const whole = yield* readNow(client, asked);
      const { id } = whole.review;

      const readEdits = Effect.gen(function* () {
        const found = yield* askSince(client);

        return found.edits > 0
          ? { edits: { found, ...(yield* openView(id, 'since')) } }
          : undefined;
      }).pipe(
        Effect.timeout('30 seconds'),
        Effect.tapError((error) => Effect.logWarning('Cannot show the edits again.', error)),
        Effect.orElseSucceed(() => undefined),
      );

      // Another window can have picked another base.
      const isSame = whole.review.branch === branch && whole.review.base === base;

      // Without the edits there is still the whole branch.
      const edits = isSame ? yield* readEdits : undefined;

      const review = edits ? whole.review : (yield* openView(id, 'whole')).review;

      return { ...whole, review, ...edits };
    }),
  );
});

/** Reads the review as it is now, while the one on screen stays in use. */
export class ReadAgain extends Command.Service<ReadAgain>()('lagotto/ui/ReadAgain', {
  args: {
    version: Schema.Int,
    folder: Schema.String,
    base: Schema.optionalKey(PickedBase),
    previous: Schema.optionalKey(PreviousMarks),
    pushed: Schema.optionalKey(PushedBranch),
    /** Whether the reader asked for another review, so that a new comment without text can go. */
    leaves: Schema.optionalKey(Schema.Literal(true)),
    editsOf: Schema.optionalKey(EditsOf),
  },
  success: ReviewMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const connections = yield* Connections;

      return ({ version, leaves, editsOf, ...asked }) =>
        (editsOf === undefined
          ? connections.open(version, (client) => readNow(client, asked))
          : readWithEdits(connections, version, editsOf, asked)
        ).pipe(
          Effect.tap(() => (leaves ? waitForSending : waitForComment)),
          Effect.match({
            onSuccess: (opened) => ReviewMessage.LoadedAgain({ version, ...opened }),
            onFailure: (error) => ReviewMessage.FailedLoad({ version, message: explain(error) }),
          }),
        );
    }),
  );
}

/** Finds the worktree of a dropped folder, of a project in T3, or of one that the reader picks now. */
export class FindProject extends Command.Service<FindProject>()('lagotto/ui/FindProject', {
  args: {
    dropped: Schema.optionalKey(Schema.String),
    inT3: Schema.optionalKey(Schema.String),
  },
  success: ReviewMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { apart } = yield* Connections;

      return (asked) =>
        apart((client) => client.findProject(asked)).pipe(
          Effect.match({
            onSuccess: (folder) => ReviewMessage.FoundProject({ folder }),
            onFailure: (error) => ReviewMessage.FailedProject({ message: explain(error) }),
          }),
        );
    }),
  );
}

/** Takes a project off the list, and then finds the reviews that are left to go to. */
export class RemoveProject extends Command.Service<RemoveProject>()('lagotto/ui/RemoveProject', {
  args: { project: Schema.String },
  success: ReviewMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { apart } = yield* Connections;

      const remove = Effect.fnUntraced(function* (client: Client, repository: string) {
        yield* client
          .setRemoved({ repository, isRemoved: true })
          .pipe(Effect.timeout('30 seconds'));

        // It is off the list by now, so the start page has to do without these.
        return yield* client.findOpened().pipe(
          Effect.timeout('30 seconds'),
          Effect.orElseSucceed(() => ({ reviews: [], now: 0 })),
        );
      });

      return ({ project }) =>
        apart((client) => remove(client, project)).pipe(
          Effect.match({
            onSuccess: (found) => ReviewMessage.RemovedProject({ project, ...found }),
            onFailure: (error) => ReviewMessage.FailedRemoval({ message: explain(error) }),
          }),
        );
    }),
  );
}

export class RestoreProject extends Command.Service<RestoreProject>()('lagotto/ui/RestoreProject', {
  args: { removed: Removed },
  success: ReviewMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { apart } = yield* Connections;

      return ({ removed }) => {
        const asked = { repository: removed.project.folder, isRemoved: false };

        return apart((client) => client.setRemoved(asked)).pipe(
          Effect.timeout('30 seconds'),
          Effect.match({
            onSuccess: () => ReviewMessage.RestoredProject({ removed }),
            onFailure: (error) => ReviewMessage.FailedRestore({ removed, message: explain(error) }),
          }),
        );
      };
    }),
  );
}

/** Counts the files that are left to view in another worktree. */
export class CountLeft extends Command.Service<CountLeft>()('lagotto/ui/CountLeft', {
  args: { folder: Schema.String },
  success: ReviewMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { current } = yield* Connections;

      return ({ folder }) =>
        Effect.flatMap(current, (client) => client.countLeft({ folder })).pipe(
          Effect.timeout('30 seconds'),
          Effect.match({
            onSuccess: (left) => ReviewMessage.CountedLeft({ folder, left }),
            onFailure: () => ReviewMessage.CountedLeft({ folder }),
          }),
        );
    }),
  );
}

/** Lists the branches of a project. Without a name, it is the one on screen. */
export class FindBranches extends Command.Service<FindBranches>()('lagotto/ui/FindBranches', {
  args: { repository: Schema.String },
  success: ReviewMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { current } = yield* Connections;

      return ({ repository }) => {
        const asked = repository === '' ? {} : { repository };

        return Effect.flatMap(current, (client) => client.findBranches(asked)).pipe(
          Effect.timeout('30 seconds'),
          Effect.match({
            onSuccess: (found) => ReviewMessage.FoundBranches({ repository, found }),
            onFailure: (error) =>
              ReviewMessage.FailedBranches({ repository, message: explain(error) }),
          }),
        );
      };
    }),
  );
}

/** Shows what is loaded in another view, while the one on screen stays in use. */
export class ShowLoaded extends Command.Service<ShowLoaded>()('lagotto/ui/ShowLoaded', {
  args: {
    version: Schema.Int,
    id: Schema.String,
    view: Schema.Literals(['since', 'whole']),
    previous: Schema.optionalKey(PreviousMarks),
  },
  success: ReviewMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const connections = yield* Connections;

      return ({ version, ...asked }) =>
        connections
          .open(version, (client) => client.showLoaded(asked).pipe(Effect.timeout('30 seconds')))
          .pipe(
            Effect.tap(() => waitForComment),
            Effect.match({
              onSuccess: (opened) => ReviewMessage.LoadedAgain({ version, ...opened }),
              onFailure: (error) => ReviewMessage.FailedLoad({ version, message: explain(error) }),
            }),
          );
    }),
  );
}

/** Asks what the version on screen can be compared with. */
export const findSince = Effect.fn('findSince')(
  function* (version: number) {
    const connections = yield* Connections;
    const client = yield* connections.at(version);

    return ReviewMessage.FoundSince({ version, ...(yield* askSince(client)) });
  },
  (asked, version) =>
    asked.pipe(
      Effect.timeout('30 seconds'),
      Effect.catch((error) => {
        const message = explain(error);

        return Effect.succeed(ReviewMessage.FailedSince({ version, message }));
      }),
    ),
);

/** Finds what belongs to the current file before the reader asks, so that no row moves then. */
export const findRelated = Effect.fn('findRelated')(
  function* (version: number, path: string) {
    const connections = yield* Connections;
    const client = yield* connections.at(version);

    return yield* client.findRelated({ path });
  },
  (asked, version, path) =>
    asked.pipe(
      Effect.timeout('30 seconds'),
      Effect.orElseSucceed(() => []),
      Effect.map((paths) => ReviewMessage.FoundRelated({ version, path, paths })),
    ),
);

/** Remembers which comments were on their way to somebody who can act on them. */
export class NoteCopy extends Command.Service<NoteCopy>()('lagotto/ui/NoteCopy', {
  args: copiedComments,
  success: ReviewMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const connections = yield* Connections;

      return ({ version, comments }) =>
        Effect.flatMap(connections.at(version), (client) => client.noteCopy({ comments })).pipe(
          Effect.timeout('30 seconds'),
          Effect.match({
            onSuccess: () => ReviewMessage.NotedCopy(),
            onFailure: (error) =>
              ReviewMessage.FailedNoteCopy({ version, message: explain(error) }),
          }),
        );
    }),
  );
}

/** Lets everything after it read the version on screen. */
export class UseVersion extends Command.Service<UseVersion>()('lagotto/ui/UseVersion', {
  args: { version: Schema.Int },
  success: ReviewMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const connections = yield* Connections;

      return ({ version }) => Effect.as(connections.use(version), ReviewMessage.UsedVersion());
    }),
  );
}

export class SaveChoices extends Command.Service<SaveChoices>()('lagotto/ui/SaveChoices', {
  args: changedChoices,
  success: ReviewMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { current } = yield* Connections;

      return ({ changes }) =>
        Effect.flatMap(current, (client) => client.saveChoices({ changes })).pipe(
          Effect.timeout('30 seconds'),
          Effect.match({
            onSuccess: () => ReviewMessage.SavedChoices({ changes }),
            onFailure: (error) => ReviewMessage.FailedSave({ changes, message: explain(error) }),
          }),
        );
    }),
  );
}

export class SaveMarks extends Command.Service<SaveMarks>()('lagotto/ui/SaveMarks', {
  args: changesToSave,
  success: ReviewMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { current } = yield* Connections;

      return (changes) =>
        Effect.flatMap(current, (client) => client.saveMarks(changes)).pipe(
          Effect.timeout('30 seconds'),
          Effect.match({
            onSuccess: () => ReviewMessage.SavedMarks(changes),
            onFailure: (error) =>
              ReviewMessage.FailedMarks({ ...changes, message: explain(error) }),
          }),
        );
    }),
  );
}

export class OpenInEditor extends Command.Service<OpenInEditor>()('lagotto/ui/OpenInEditor', {
  args: FileLine.fields,
  success: ReviewMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { current } = yield* Connections;

      return ({ index, line }) =>
        Effect.flatMap(current, (client) => client.openInEditor({ index, line })).pipe(
          Effect.timeout('30 seconds'),
          Effect.match({
            onSuccess: () => ReviewMessage.OpenedEditor(),
            onFailure: (error) => ReviewMessage.FailedEditor({ message: explain(error) }),
          }),
        );
    }),
  );
}

export class SaveComments extends Command.Service<SaveComments>()('lagotto/ui/SaveComments', {
  args: { comments: Schema.Array(Comment) },
  success: ReviewMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { current } = yield* Connections;

      const pending = new Map<string, { split: string; prior: readonly string[] }>();

      return ({ comments }) => {
        const changes = comments.map((comment) => {
          const id = comment.target ?? comment.id;
          const previous = pending.get(id) ?? { split: crypto.randomUUID(), prior: [] };

          pending.set(id, { split: previous.split, prior: [...previous.prior, comment.text] });

          return { ...comment, ...previous };
        });

        return Effect.flatMap(current, (client) => client.saveComments({ comments: changes })).pipe(
          Effect.timeout('30 seconds'),
          Effect.match({
            onSuccess: (saved) => {
              for (const { id, target } of comments) {
                pending.delete(target ?? id);
              }

              return ReviewMessage.SavedComments({ saved });
            },
            onFailure: (error) =>
              ReviewMessage.FailedComments({ comments, message: explain(error) }),
          }),
        );
      };
    }),
  );
}

/** Says nothing when it fails, because the reader loses little and can do nothing about it. */
export class SavePlace extends Command.Service<SavePlace>()('lagotto/ui/SavePlace', {
  args: { version: Schema.Int, place: ReadingPlace },
  success: ReviewMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const connections = yield* Connections;

      return ({ version, place }) =>
        Effect.flatMap(connections.at(version), (client) => client.savePlace({ place })).pipe(
          Effect.timeout('30 seconds'),
          Effect.ignore,
          Effect.as(ReviewMessage.SavedPlace()),
        );
    }),
  );
}

/** Reads the code that comments are about, because the page has only the code on screen. */
export class ReadCommentCode extends Command.Service<ReadCommentCode>()(
  'lagotto/ui/ReadCommentCode',
  {
    args: { version: Schema.Int, comments: Schema.Array(LinesComment) },
    success: ReviewMessage,
    mode: 'switch',
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { current } = yield* Connections;

      return ({ version, comments }) =>
        Effect.flatMap(current, (client) => client.readCommentCode({ comments })).pipe(
          // The browser allows a copy only shortly after the press.
          Effect.timeout('3 seconds'),
          // The comments and their places are still worth copying.
          Effect.orElseSucceed(() => []),
          Effect.map((code) => ReviewMessage.ReadCode({ version, code })),
        );
    }),
  );
}

export class ReadPlaces extends Command.Service<ReadPlaces>()('lagotto/ui/ReadPlaces', {
  args: { version: Schema.Int, places: Schema.Array(PlaceToCopy) },
  success: ReviewMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { current } = yield* Connections;

      const read = Effect.fn('readPlace')(function* (place: typeof PlaceToCopy.Type) {
        const { index, path, covered } = place;
        const about = index === undefined ? { path } : { index, path };
        const client = yield* current;

        return { place, code: yield* client.readCode({ ...about, lines: covered.lines }) };
      });

      return ({ version, places }) =>
        Effect.forEach(places, read, { concurrency: 8 }).pipe(
          // The browser allows a copy only shortly after the press.
          Effect.timeout('3 seconds'),
          Effect.match({
            onSuccess: (all) => ReviewMessage.ReadPlaces({ version, read: all }),
            onFailure: () => ReviewMessage.FailedPlaces(),
          }),
        );
    }),
  );
}

export class FindBases extends Command.Service<FindBases>()('lagotto/ui/FindBases', {
  args: {},
  success: ReviewMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { current } = yield* Connections;

      return () =>
        Effect.flatMap(current, (client) => client.findBases()).pipe(
          Effect.timeout('30 seconds'),
          Effect.match({
            onSuccess: (bases) => ReviewMessage.FoundBases({ bases }),
            onFailure: (error) => ReviewMessage.FailedBases({ message: explain(error) }),
          }),
        );
    }),
  );
}

/** Finds files outside the change. Without an answer, the changed ones are still there to pick. */
export class FindUnchanged extends Command.Service<FindUnchanged>()('lagotto/ui/FindUnchanged', {
  args: { version: Schema.Int, query: Schema.String },
  success: ReviewMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { current } = yield* Connections;

      return ({ version, query }) =>
        Effect.flatMap(current, (client) => client.findUnchanged({ query })).pipe(
          Effect.timeout('30 seconds'),
          Effect.orElseSucceed(() => []),
          Effect.map((paths) => ReviewMessage.FoundUnchanged({ version, paths })),
        );
    }),
  );
}

export class OpenUnchanged extends Command.Service<OpenUnchanged>()('lagotto/ui/OpenUnchanged', {
  args: { version: Schema.Int, path: Schema.String },
  success: ReviewMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { current } = yield* Connections;

      return ({ version, path }) =>
        Effect.flatMap(current, (client) => client.openUnchanged({ path })).pipe(
          Effect.timeout('30 seconds'),
          Effect.match({
            onSuccess: (file) => ReviewMessage.OpenedUnchanged({ version, path, file }),
            onFailure: (error) =>
              ReviewMessage.OpenedUnchanged({ version, path, problem: explain(error) }),
          }),
        );
    }),
  );
}

export class FindName extends Command.Service<FindName>()('lagotto/ui/FindName', {
  args: { version: Schema.Int, by: Schema.String, ...NameAt.fields },
  success: ReviewMessage,
  // The reader can go back to an earlier name, which still needs its answer.
  mode: 'concurrent',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { current } = yield* Connections;

      return ({ version, by, ...at }) =>
        Effect.flatMap(current, (client) => client.findName(at)).pipe(
          Effect.timeout('30 seconds'),
          Effect.match({
            onSuccess: (found) => ReviewMessage.FoundName({ version, by, found }),
            onFailure: (error) =>
              ReviewMessage.FailedName({ version, by, message: explain(error) }),
          }),
        );
    }),
  );
}

export class SearchText extends Command.Service<SearchText>()('lagotto/ui/SearchText', {
  args: { query: Schema.String, ...SearchedFiles.fields },
  success: ReviewMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { current } = yield* Connections;

      return ({ query, ...where }) =>
        Effect.flatMap(current, (client) => client.searchText({ query, ...where })).pipe(
          Effect.timeout('30 seconds'),
          Effect.match({
            onSuccess: (found) => ReviewMessage.FoundText({ query, found }),
            onFailure: (error) => ReviewMessage.FailedSearch({ query, message: explain(error) }),
          }),
        );
    }),
  );
}

const pages = Layer.effect(
  Pages,
  Effect.gen(function* () {
    const connections = yield* Connections;

    const at = (version: number): PageSource => {
      const client = connections.at(version);

      return {
        read: (index, content) =>
          Effect.flatMap(client, ({ readPage, readBase, readPicture }) => {
            const requests = {
              page: () => readPage({ index }),
              base: () => readBase({ index }),
              before: () => readPicture({ index, side: 'before' }),
              after: () => readPicture({ index, side: 'after' }),
            };

            return requests[content]();
          }).pipe(Effect.timeout('30 seconds')),
        readOldFile: (index, withScopes) =>
          Effect.flatMap(client, ({ readOldFile }) => readOldFile({ index, withScopes })).pipe(
            Effect.timeout('30 seconds'),
          ),
        readHidden: (lines) =>
          Effect.flatMap(client, ({ readHidden }) => readHidden(lines)).pipe(
            Effect.timeout('30 seconds'),
          ),
        attachFile: (name, bytes) =>
          Effect.flatMap(client, ({ attachFile }) => attachFile({ name, bytes })).pipe(
            Effect.timeout('30 seconds'),
            Effect.mapError((error) => new ReviewError({ message: explain(error) })),
          ),
        readAttachment: (path) =>
          Effect.flatMap(client, ({ readAttachment }) => readAttachment({ path })).pipe(
            Effect.timeout('30 seconds'),
          ),
        batchLimit: pageBatchLimit,
        readPages: (indices) =>
          Effect.flatMap(client, ({ readPages }) => readPages({ indices })).pipe(
            Effect.timeout('30 seconds'),
          ),
      };
    };

    return { ...at(0), at };
  }),
);

/** What the review needs from the host. */
export const hostLayer = Layer.mergeAll(
  ReadReview.layer,
  ReadAgain.layer,
  ShowLoaded.layer,
  NoteCopy.layer,
  UseVersion.layer,
  FindBranches.layer,
  CountLeft.layer,
  FindProject.layer,
  RemoveProject.layer,
  RestoreProject.layer,
  SaveChoices.layer,
  SaveMarks.layer,
  SaveComments.layer,
  SavePlace.layer,
  ReadCommentCode.layer,
  ReadPlaces.layer,
  OpenInEditor.layer,
  FindBases.layer,
  FindUnchanged.layer,
  OpenUnchanged.layer,
  FindName.layer,
  SearchText.layer,
  pages,
);
