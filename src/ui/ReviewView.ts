import { Effect, Schema, Layer, Stream, Queue } from 'effect';
import { RpcClient } from 'effect/rpc';
import { Command, Mount, Component, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';

import { Review, ReviewError, Reviews } from '../core/review.ts';
import { button } from '../kit/button.ts';
import { DiffView, Pages } from '../kit/DiffView.ts';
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

    return { ...file, kind, label: status + from + mode };
  });

const PresentedReview = Schema.Struct({
  ...Review.fields,
  files: Schema.Array(
    Schema.Struct({
      ...Review.fields.files.value.fields,
      kind: Schema.String,
      label: Schema.String,
    }),
  ),
});

export const ReviewMessage = UiSchema.TaggedEnum({
  LoadedReview: { review: Review },
  FailedReview: { message: Schema.String },
  ScrolledList: { start: Schema.Int },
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

const rowHeight = rowHeights.fileRow;
const overscan = 8;
const capacity = 64;

export const TrackList = Mount.makeStream(
  'TrackList',
  { args: { selected: Schema.Int } },
  (node: HTMLElement, _initial, changes) =>
    Stream.callback<number>(
      Effect.fnUntraced(function* (queue) {
        let start = 0;

        const scroll = () => {
          const next = Math.max(0, Math.floor(node.scrollTop / rowHeight) - overscan);

          if (next !== start) {
            start = next;
            Queue.offerUnsafe(queue, start);
          }
        };

        const remove = () => {
          node.removeEventListener('scroll', scroll);
        };

        const follow = ({ selected }: { selected: number }) =>
          Effect.sync(() => {
            const top = selected * rowHeight;

            if (top < node.scrollTop || top + rowHeight > node.scrollTop + node.clientHeight) {
              node.scrollTop = top;
            }
          });

        node.addEventListener('scroll', scroll);
        yield* Effect.addFinalizer(() => Effect.sync(remove));
        yield* Stream.runForEach(changes, follow).pipe(Effect.forkScoped);
      }),
    ),
);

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
      start: Schema.Int,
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
        start: 0,
      }),
    FailedReview: (context, { message }) => context.set({ state: 'failed', error: message }),
    ScrolledList: ({ model }, { start }) => (model.state === 'ready' ? { ...model, start } : model),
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
          h.p.attr('role', 'alert').children(model.error),
        );
    }

    if (model.state === 'loading') {
      return h.main.class('notice', 'noticePage').children('Reading changes…');
    }

    const { review, selected } = model;
    const file = review.files[selected];

    const list = review.files
      .slice(model.start, model.start + capacity)
      .map(({ path, status }, position) => {
        const index = position + model.start;
        const pressed = index === selected ? 'true' : 'false';

        return button(h, 'row', ReviewMessage.ClickedFile({ index }))
          .class('fileRow')
          .attr('aria-pressed', pressed)
          .children(
            h.span
              .class('status')
              .attr('data-status', status)
              .attr('title', statusNames[status] ?? status)
              .children(status),
            h.span.class('fileName').children(path),
          );
      });

    const track = TrackList({ selected }).pipe(
      Mount.map((start) => ReviewMessage.ScrolledList({ start })),
    );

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
      h.header
        .class('topBar')
        .children(
          h.img.class('logo').attr('src', '/assets/icons/lagotto-48.png').attr('alt', ''),
          h.strong.class('brand').children('Lagotto'),
          h.span.class('branch').children(review.branch),
          h.span('against'),
          h.b.class('base').children(review.base),
          Settings(h, { props: {}, fallback: () => h.span('Settings unavailable') }),
        ),
      h.div.class('workspace').children(
        h.aside.class('files').children(
          h.h2
            .class('filesHeading')
            .children(
              'Changed files',
              h.span.class('filesCount').children(String(review.files.length)),
            ),
          h.nav
            .class('fileList')
            .style({ '--size-file-row': pixels(rowHeight) })
            .onMount(track)
            .children(
              h.div
                .style({ height: pixels(review.files.length * rowHeight) })
                .children(
                  h.div.style({ paddingTop: pixels(model.start * rowHeight) }).children(list),
                ),
            ),
        ),
        detail,
      ),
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
