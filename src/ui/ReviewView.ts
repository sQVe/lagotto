import { Effect, Schema, Layer } from 'effect';
import { RpcClient } from 'effect/rpc';
import { Command, Component, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';

import { Review, ReviewError, Reviews } from '../core/review.ts';
import { DiffView, Pages } from '../kit/DiffView.ts';
import { FileTree } from '../kit/FileTree.ts';
import { ResizePanel } from '../kit/resizer.ts';
import { pixels, rowHeights } from '../kit/rowHeights.ts';
import { Settings } from './Settings.ts';

const statusNames: Record<string, string> = {
  A: 'Added',
  D: 'Deleted',
  M: 'Modified',
  R: 'Renamed',
  '?': 'Untracked',
  T: 'Type changed',
};

const groupNames = {
  code: 'Code',
  tests: 'Tests',
  docs: 'Docs',
  config: 'Config',
  generated: 'Generated',
};

const formatFiles = (review: typeof Review.Type) =>
  review.files.map((file) => {
    let kind = 'change';

    if (file.status === 'A' || file.status === '?') {
      kind = 'new';
    }

    if (file.status === 'D') {
      kind = 'deleted';
    }

    const status = statusNames[file.status] ?? file.status;
    const from = file.from === undefined ? '' : ' from ' + file.from;
    const mode = file.mode === undefined ? '' : ' · ' + file.mode;

    const why = file.reason === undefined ? '' : ' · Starts closed: ' + file.reason;

    return {
      ...file,
      group: groupNames[file.group],
      kind,
      label: status + from + mode + why,
      ...(file.reason === undefined ? {} : { closed: true }),
    };
  });

const PresentedReview = Schema.Struct({
  ...Review.fields,
  files: Schema.Array(
    Schema.Struct({
      ...Review.fields.files.value.fields,
      group: Schema.String,
      kind: Schema.String,
      label: Schema.String,
      closed: Schema.optionalKey(Schema.Boolean),
    }),
  ),
});

export const ReviewMessage = UiSchema.TaggedEnum({
  LoadedReview: { review: Review },
  FailedReview: { message: Schema.String },
  ViewedFile: { index: Schema.Int },
  ClickedFile: { index: Schema.Int },
});

export class ReadReview extends Command.Service<ReadReview>()('lagotto/ui/ReadReview', {
  args: {},
  success: ReviewMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* RpcClient.make(Reviews);

      return () =>
        client.readReview().pipe(
          Effect.timeout('30 seconds'),
          Effect.match({
            onSuccess: (review) => ReviewMessage.LoadedReview({ review }),
            onFailure: (error) => {
              const message =
                error instanceof ReviewError
                  ? error.message
                  : 'Cannot reach the review host. Restart Lagotto.';

              return ReviewMessage.FailedReview({ message });
            },
          }),
        );
    }),
  );
}

export const ReviewViewNoDeps = Html.component({
  name: 'ReviewView',
  props: Schema.Struct({}),
  model: Schema.Union([
    Schema.Struct({ state: Schema.Literal('loading') }),
    Schema.Struct({ state: Schema.Literal('failed'), error: Schema.String }),
    Schema.Struct({
      state: Schema.Literal('ready'),
      review: PresentedReview,
      selected: Schema.Int,
      jump: Schema.Int,
      sequence: Schema.Int,
    }),
  ]),
  message: ReviewMessage,
}).make({
  init: (context) => context.set({ state: 'loading' }).run(ReadReview.make({})),
  update: {
    LoadedReview: (context, { review }) =>
      context.set({
        state: 'ready',
        review: { ...review, files: formatFiles(review) },
        selected: 0,
        jump: 0,
        sequence: 0,
      }),
    FailedReview: (context, { message }) => context.set({ state: 'failed', error: message }),
    ViewedFile: ({ model }, { index }) =>
      model.state === 'ready' ? { ...model, selected: index } : model,
    ClickedFile: ({ model }, { index }) =>
      model.state === 'ready'
        ? { ...model, selected: index, jump: index, sequence: model.sequence + 1 }
        : model,
  },
  view: (h, model) => {
    if (model.state === 'failed') {
      return h.main
        .class('notice', 'noticePage')
        .children(
          h.h1.class('noticeHeading').children('Review unavailable'),
          h.p.class('noticeText').attr('role', 'alert').children(model.error),
        );
    }

    if (model.state === 'loading') {
      return h.main.class('notice', 'noticePage').children('Reading changes…');
    }

    const { review, selected } = model;
    const file = review.files[selected];

    const detail = file
      ? h.section.class('detail').children(
          h.h2
            .class('detailHeading')
            .children(file.path, h.span(statusNames[file.status] ?? file.status)),
          DiffView(h, {
            onEmit: { Scrolled: ({ index }) => ReviewMessage.ViewedFile({ index }) },
            props: { files: review.files, jump: model.jump, sequence: model.sequence },
            fallback: () => h.p.class('notice').children('Cannot display changes.'),
          }),
        )
      : h.section.class('notice').children('No changes since the merge base.');

    return h.main.class('review').children(
      h.aside.class('sidebar').children(
        h.header
          .class('sidebarHeader')
          .style({ height: pixels(rowHeights.windowHeader) })
          .children(
            h.img.class('logo').attr('src', '/assets/icons/lagotto-48.png').attr('alt', 'Lagotto'),
            h.div.class('compared').children(
              h.h1.class('branch').attr('title', review.branch).children(review.branch),
              h.p
                .class('base')
                .attr('title', review.base)
                .children('against ' + review.base),
            ),
            h.span
              .class('filesCount')
              .attr('title', 'Changed files')
              .children(String(review.files.length)),
          ),
        FileTree(h, {
          onEmit: { Selected: ({ index }) => ReviewMessage.ClickedFile({ index }) },
          props: { files: review.files, selected },
          fallback: () => h.p.class('notice').children('Cannot display the files.'),
        }),
        Settings(h, { props: {}, fallback: () => h.span('Settings unavailable') }),
        h.div
          .class('resizer', 'fileEdge')
          .attr('role', 'separator')
          .attr('aria-orientation', 'vertical')
          .attr('aria-label', 'Width of changed files')
          .attr('tabindex', '0')
          .onMount(ResizePanel()),
      ),
      detail,
    );
  },
});

const pages = Layer.effect(
  Pages,
  Effect.gen(function* () {
    const client = yield* RpcClient.make(Reviews);

    return {
      read: (index: number, base: boolean) =>
        (base ? client.readBase({ index }) : client.readPage({ index })).pipe(
          Effect.timeout('30 seconds'),
        ),
    };
  }),
);

export const ReviewView = ReviewViewNoDeps.pipe(
  Component.provide(Layer.merge(ReadReview.layer, pages)),
);
