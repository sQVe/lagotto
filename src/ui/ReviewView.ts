import { Effect, Schema } from 'effect';
import { RpcClient } from 'effect/rpc';
import { Command, Component, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';

import { Review, ReviewError, Reviews } from '../core/review.ts';
import { DiffView } from '../kit/DiffView.ts';

export const ReviewMessage = UiSchema.TaggedEnum({
  LoadedReview: { review: Review },
  FailedReview: { message: Schema.String },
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

const statusNames: Record<string, string> = {
  A: 'Added',
  D: 'Deleted',
  M: 'Modified',
  R: 'Renamed',
  '?': 'Untracked',
  T: 'Type changed',
};

export const ReviewViewNoDeps = Html.component({
  name: 'ReviewView',
  props: Schema.Struct({}),
  model: Schema.Union([
    Schema.Struct({ state: Schema.Literal('loading') }),
    Schema.Struct({ state: Schema.Literal('failed'), error: Schema.String }),
    Schema.Struct({ state: Schema.Literal('ready'), review: Review, selected: Schema.Int }),
  ]),
  message: ReviewMessage,
}).make({
  init: (context) => context.set({ state: 'loading' }).run(ReadReview.make({})),
  update: {
    LoadedReview: (context, { review }) => context.set({ state: 'ready', review, selected: 0 }),
    FailedReview: (context, { message }) => context.set({ state: 'failed', error: message }),
    ClickedFile: ({ model }, { index }) =>
      model.state === 'ready' ? { ...model, selected: index } : model,
  },
  view: (h, model) => {
    if (model.state === 'failed') {
      return h.main
        .class('notice')
        .children(h.h1('Review unavailable'), h.p.attr('role', 'alert').children(model.error));
    }

    if (model.state === 'loading') {
      return h.main.class('notice').children('Reading changes…');
    }

    const { review, selected } = model;
    const file = review.files[selected];

    const list = review.files.map(({ path, status }, index) => {
      const pressed = index === selected ? 'true' : 'false';

      return h.button
        .attr('aria-pressed', pressed)
        .on('click', ReviewMessage.ClickedFile({ index }))
        .children(
          h.span
            .class('status')
            .attr('data-status', status)
            .attr('title', statusNames[status] ?? status)
            .children(status),
          h.span(path),
        );
    });

    const detail = file
      ? h.section(
          h.h2(file.path, h.span(statusNames[file.status] ?? file.status)),
          DiffView(h, {
            key: file.path,
            props: { patch: file.patch },
            fallback: () => h.pre(file.patch),
          }),
        )
      : h.section.class('notice').children('No changes since the merge base.');

    return h.main(
      h.header(
        h.img.attr('src', '/assets/icons/lagotto-48.png').attr('alt', ''),
        h.strong('Lagotto'),
        h.span.class('branch').children(review.branch),
        h.span('against'),
        h.b(review.base),
      ),
      h.div
        .class('workspace')
        .children(
          h.aside(h.h2('Changed files', h.span(String(review.files.length))), h.nav(list)),
          detail,
        ),
    );
  },
});

export const ReviewView = ReviewViewNoDeps.pipe(Component.provide(ReadReview.layer));
