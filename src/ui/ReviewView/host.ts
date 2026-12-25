import { Effect, Layer, Schema } from 'effect';
import { RpcClient } from 'effect/rpc';
import { Command } from 'effect/ui';

import { ChoiceChanges } from '../../core/choices/choices.ts';
import {
  Comment,
  FileLine,
  pageBatchLimit,
  ReviewError,
  Reviews,
  SearchedFiles,
} from '../../core/review.ts';
import type { HiddenLines } from '../../core/review.ts';
import { Pages } from '../DiffView/DiffView.ts';
import type { Content } from '../DiffView/DiffView.ts';
import { changesToSave, ReviewMessage } from './definition.ts';

const explain = (error: unknown) =>
  error instanceof ReviewError ? error.message : 'Cannot reach the review host. Restart Lagotto.';

export class ReadReview extends Command.Service<ReadReview>()('lagotto/ui/ReadReview', {
  args: {},
  success: ReviewMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* RpcClient.make(Reviews);

      return () =>
        // The host knows the repository, which some choices belong to, once it has read the review.
        Effect.all([client.readReview(), client.readChoices()]).pipe(
          Effect.timeout('30 seconds'),
          Effect.match({
            onSuccess: ([opened, saved]) => ReviewMessage.LoadedReview({ ...opened, ...saved }),
            onFailure: (error) => ReviewMessage.FailedReview({ message: explain(error) }),
          }),
        );
    }),
  );
}

export class SaveChoices extends Command.Service<SaveChoices>()('lagotto/ui/SaveChoices', {
  args: { changes: ChoiceChanges },
  success: ReviewMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* RpcClient.make(Reviews);

      return ({ changes }) =>
        client.saveChoices({ changes }).pipe(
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
      const client = yield* RpcClient.make(Reviews);

      return (changes) =>
        client.saveMarks(changes).pipe(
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
      const client = yield* RpcClient.make(Reviews);

      return ({ index, line }) =>
        client.openInEditor({ index, line }).pipe(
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
      const client = yield* RpcClient.make(Reviews);

      return ({ comments }) =>
        client.saveComments({ comments }).pipe(
          Effect.timeout('30 seconds'),
          Effect.match({
            onSuccess: () => ReviewMessage.SavedComments(),
            onFailure: (error) =>
              ReviewMessage.FailedComments({ comments, message: explain(error) }),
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
      const client = yield* RpcClient.make(Reviews);

      return ({ query, ...where }) =>
        client.searchText({ query, ...where }).pipe(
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
    const client = yield* RpcClient.make(Reviews);

    return {
      read: (index: number, content: Content) => {
        const requests = {
          page: () => client.readPage({ index }),
          base: () => client.readBase({ index }),
          before: () => client.readPicture({ index, side: 'before' }),
          after: () => client.readPicture({ index, side: 'after' }),
        };

        return requests[content]().pipe(Effect.timeout('30 seconds'));
      },
      readOldFile: (index: number) =>
        client.readOldFile({ index }).pipe(Effect.timeout('30 seconds')),
      readHidden: (lines: HiddenLines) =>
        client.readHidden(lines).pipe(Effect.timeout('30 seconds')),
      batchLimit: pageBatchLimit,
      readPages: (indices: readonly number[]) =>
        client.readPages({ indices }).pipe(Effect.timeout('30 seconds')),
    };
  }),
);

/** What the review needs from the host. */
export const hostLayer = Layer.mergeAll(
  ReadReview.layer,
  SaveChoices.layer,
  SaveMarks.layer,
  SaveComments.layer,
  OpenInEditor.layer,
  SearchText.layer,
  pages,
);
