import { Effect, Schema, Layer } from 'effect';
import { RpcClient } from 'effect/rpc';
import { Command, Component, UiSchema } from 'effect/ui';
import { Html, HtmlSubscription } from 'effect/ui/html';

import { folderOrder } from '../core/fileGroups.ts';
import { isFiltering, matchFiles } from '../core/narrow.ts';
import type { Filter } from '../core/narrow.ts';
import { pageBatchLimit, Review, ReviewError, Reviews } from '../core/review.ts';
import { button } from '../kit/button.ts';
import { menuFor } from '../kit/contextMenu.ts';
import { DiffView, Pages } from '../kit/DiffView.ts';
import type { Content } from '../kit/DiffView.ts';
import { FileTree } from '../kit/FileTree.ts';
import { plural } from '../kit/plural.ts';
import { ResizePanel } from '../kit/resizer.ts';
import { tip, Tooltip } from '../kit/Tooltip.ts';
import { ActionMenu } from './ActionMenu.ts';
import { CommandMenu } from './CommandMenu.ts';
import { commands, hotkey } from './commands.ts';
import { FileFilter } from './FileFilter.ts';
import { FileGrouping, Grouping, savedGrouping, saveGrouping } from './FileGrouping.ts';
import { Logo } from './Logo.ts';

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

    // Each part leads with a separator that the first one shown does not need.
    const note = (from + mode + why).replace(/^ (?:· )?/u, '');

    return {
      ...file,
      group: groupNames[file.group],
      kind,
      label: status + from + mode + why,
      ...(note === '' ? {} : { note }),
      ...(file.reason === undefined ? {} : { closed: true }),
    };
  });

const noFilter: Filter = { name: '', kinds: [] };

const countKinds = (files: readonly { group: string }[]) => {
  const counts = new Map<string, number>();

  for (const { group } of files) {
    counts.set(group, (counts.get(group) ?? 0) + 1);
  }

  return Array.from(counts, ([name, count]) => ({ name, count }));
};

const countFiles = (total: number, matching: number | undefined) =>
  (matching === undefined ? '' : matching + ' of ') + plural(total, 'file');

const toggle = (kinds: readonly string[], kind: string) =>
  kinds.includes(kind) ? kinds.filter((other) => other !== kind) : [...kinds, kind];

// The host lists files by kind, so only the other grouping needs an order of its own.
const orderBy = (files: readonly { path: string }[], grouping: typeof Grouping.Type) =>
  grouping === 'folder' ? folderOrder(files) : Array.from(files.keys());

const narrow = <M extends { review: typeof PresentedReview.Type; order: readonly number[] }>(
  model: M,
  { name, kinds }: Filter,
) => ({
  ...model,
  name,
  kinds,
  listed: matchFiles(model.review.files, model.order, { name, kinds }),
});

const closedAtFirst = (files: readonly { closed?: boolean }[]) =>
  files.flatMap((file, index) => (file.closed === true ? [index] : []));

const show = <M extends { sequence: number }>(model: M, act: 'jump' | 'visit', index: number) => ({
  ...model,
  selected: index,
  act,
  target: index,
  sequence: model.sequence + 1,
});

const step = <M extends { sequence: number; selected: number; listed: readonly number[] }>(
  model: M,
  distance: number,
) => {
  const next = model.listed[model.listed.indexOf(model.selected) + distance];

  return next === undefined ? model : show(model, 'visit', next);
};

const PresentedReview = Schema.Struct({
  ...Review.fields,
  files: Schema.Array(
    Schema.Struct({
      ...Review.fields.files.value.fields,
      group: Schema.String,
      kind: Schema.String,
      label: Schema.String,
      note: Schema.optionalKey(Schema.String),
      closed: Schema.optionalKey(Schema.Boolean),
    }),
  ),
});

export const ReviewMessage = UiSchema.TaggedEnum({
  LoadedReview: { review: Review, grouping: Grouping },
  FailedReview: { message: Schema.String },
  ViewedFile: { index: Schema.Int },
  ClickedFile: { index: Schema.Int },
  TypedName: { name: Schema.String },
  PickedKind: { kind: Schema.String },
  ClickedShowAll: {},
  PickedGrouping: { grouping: Grouping },
  PressedNextFile: {},
  PressedPreviousFile: {},
  ToggledFile: { index: Schema.Int },
  CopiedSelection: {},
  ChangedClosed: { closed: Schema.Array(Schema.Int) },
  FailedCopy: {},
  CompletedNotice: {},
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
            onSuccess: (review) =>
              ReviewMessage.LoadedReview({ review, grouping: savedGrouping() }),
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

export const SaveGrouping = Command.make(
  'SaveGrouping',
  { args: { grouping: Grouping } },
  ({ grouping }) =>
    Effect.sync(() => {
      saveGrouping(grouping);

      return Component.noop;
    }),
);

export const WaitForNotice = Command.make('WaitForNotice', { args: {}, mode: 'switch' }, () =>
  Effect.as(Effect.sleep('4 seconds'), ReviewMessage.CompletedNotice()),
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
      groups: Schema.Array(Schema.Struct({ name: Schema.String, count: Schema.Int })),
      name: Schema.String,
      kinds: Schema.Array(Schema.String),
      grouping: Grouping,
      order: Schema.Array(Schema.Int),
      listed: Schema.Array(Schema.Int),
      selected: Schema.Int,
      act: Schema.Literals(['jump', 'visit', 'toggle', 'copy']),
      target: Schema.Int,
      sequence: Schema.Int,
      closed: Schema.Array(Schema.Int),
      copyFailed: Schema.Boolean,
    }),
  ]),
  message: ReviewMessage,
}).make({
  init: (context) => context.set({ state: 'loading' }).run(ReadReview.make({})),
  update: {
    LoadedReview: (context, { review, grouping }) => {
      const files = formatFiles(review);
      const order = orderBy(files, grouping);
      const first = order[0] ?? 0;

      return context.set({
        state: 'ready',
        review: { ...review, files },
        groups: countKinds(files),
        ...noFilter,
        grouping,
        order,
        listed: order,
        selected: first,
        act: 'jump',
        target: first,
        sequence: 0,
        closed: closedAtFirst(files),
        copyFailed: false,
      });
    },
    FailedReview: (context, { message }) => context.set({ state: 'failed', error: message }),
    ViewedFile: ({ model }, { index }) =>
      model.state === 'ready' ? { ...model, selected: index } : model,
    ClickedFile: ({ model }, { index }) => {
      if (model.state !== 'ready') {
        return model;
      }

      const revealed = model.listed.includes(index) ? model : narrow(model, noFilter);

      return show(revealed, 'jump', index);
    },
    PressedNextFile: ({ model }) => (model.state === 'ready' ? step(model, 1) : model),
    PressedPreviousFile: ({ model }) => (model.state === 'ready' ? step(model, -1) : model),
    TypedName: ({ model }, { name }) =>
      model.state === 'ready' ? narrow(model, { name, kinds: model.kinds }) : model,
    PickedKind: ({ model }, { kind }) =>
      model.state === 'ready'
        ? narrow(model, { name: model.name, kinds: toggle(model.kinds, kind) })
        : model,
    ToggledFile: ({ model }, { index }) =>
      model.state === 'ready'
        ? { ...model, act: 'toggle', target: index, sequence: model.sequence + 1 }
        : model,
    CopiedSelection: ({ model }) =>
      model.state === 'ready' ? { ...model, act: 'copy', sequence: model.sequence + 1 } : model,
    ChangedClosed: ({ model }, { closed }) =>
      model.state === 'ready' ? { ...model, closed } : model,
    FailedCopy: (context) =>
      context.model.state === 'ready'
        ? context.set({ ...context.model, copyFailed: true }).run(WaitForNotice.make({}))
        : context.model,
    CompletedNotice: ({ model }) =>
      model.state === 'ready' ? { ...model, copyFailed: false } : model,
    PickedGrouping: (context, { grouping }) => {
      const { model } = context;

      return model.state === 'ready'
        ? context
            .set(
              narrow({ ...model, grouping, order: orderBy(model.review.files, grouping) }, model),
            )
            .run(SaveGrouping.make({ grouping }))
        : model;
    },
    ClickedShowAll: ({ model }) => (model.state === 'ready' ? narrow(model, noFilter) : model),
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

    const { review, selected, listed, grouping } = model;
    const filtering = isFiltering(model);
    const filteringMark = filtering ? '' : undefined;
    const matching = filtering ? listed.length : undefined;
    const counted = countFiles(review.files.length, matching);
    const file = review.files[selected];

    const kinds = model.groups.map((group) => ({
      ...group,
      picked: model.kinds.includes(group.name),
    }));

    const showAll = filtering
      ? button(h, 'small', ReviewMessage.ClickedShowAll()).children('Show all')
      : null;

    const heading =
      file && listed.length > 0
        ? h.h2
            .class('detailHeading')
            .children(file.path, h.span(statusNames[file.status] ?? file.status))
        : null;

    const noMatches =
      listed.length === 0 ? h.div.class('notice', 'noMatches').children('No files match.') : null;

    const copyFailure = model.copyFailed
      ? h.p.class('copyFailed').attr('role', 'alert').children('Could not copy')
      : null;

    const detail = file
      ? h.section.class('detail').children(
          heading,
          DiffView(h, {
            onEmit: {
              Scrolled: ({ index }) => ReviewMessage.ViewedFile({ index }),
              ChangedClosed: ({ closed }) => ReviewMessage.ChangedClosed({ closed }),
              StartedCopy: () => ReviewMessage.CompletedNotice(),
              FailedCopy: () => ReviewMessage.FailedCopy(),
            },
            props: {
              files: review.files,
              listed,
              act: model.act,
              target: model.target,
              sequence: model.sequence,
            },
            fallback: () => h.p.class('notice').children('Cannot display changes.'),
          }),
          noMatches,
        )
      : h.section.class('notice').children('No changes since the merge base.');

    return h.main.class('review').children(
      h.aside.class('sidebar').children(
        h.header.class('sidebarHeader').children(
          Logo(h, {}),
          h.div.class('compared').children(
            h.h1
              .class('branch')
              .attrs(tip(review.branch, 'Current branch'))
              .attrs(menuFor('branch'))
              .attr('tabindex', '0')
              .children(review.branch),
            h.p
              .class('base')
              .attrs(tip(review.base, 'What the branch is compared with'))
              .children('against ' + review.base),
          ),
        ),
        h.div.class('fileTools').children(
          FileFilter(h, {
            onEmit: {
              TypedName: ({ name }) => ReviewMessage.TypedName({ name }),
              PickedKind: ({ kind }) => ReviewMessage.PickedKind({ kind }),
            },
            props: {
              name: model.name,
              kinds,
              total: review.files.length,
            },
            fallback: () => h.p.class('notice').children('Cannot filter the files.'),
          }),
          FileGrouping(h, {
            onEmit: {
              PickedGrouping: ({ grouping: next }) =>
                ReviewMessage.PickedGrouping({ grouping: next }),
            },
            props: { grouping },
            fallback: () => h.span('Cannot group the files.'),
          }),
        ),
        FileTree(h, {
          onEmit: { Selected: ({ index }) => ReviewMessage.ClickedFile({ index }) },
          props: {
            files: review.files,
            grouped: grouping === 'kind',
            filtering,
            listed,
            selected,
          },
          fallback: () => h.p.class('notice').children('Cannot display the files.'),
        }),
        h.footer
          .class('sidebarFooter')
          .attr('data-filtering', filteringMark)
          .children(
            h.p.class('filesCount').attr('role', 'status').children(counted),
            showAll,
            CommandMenu(h, {
              onEmit: {
                PickedGrouping: ({ grouping: next }) =>
                  ReviewMessage.PickedGrouping({ grouping: next }),
                PickedKind: ({ kind }) => ReviewMessage.PickedKind({ kind }),
                PickedAll: () => ReviewMessage.ClickedShowAll(),
                PickedFile: ({ index }) => ReviewMessage.ClickedFile({ index }),
              },
              props: { grouping, kinds, filtering, files: review.files, order: model.order },
              fallback: () => h.span('Commands unavailable'),
            }),
          ),
        h.div
          .class('resizer', 'fileEdge')
          .attr('role', 'separator')
          .attr('aria-orientation', 'vertical')
          .attr('aria-label', 'Width of changed files')
          .attr('tabindex', '0')
          .onMount(ResizePanel()),
      ),
      detail,
      Tooltip(h, {}),
      ActionMenu(h, {
        onEmit: {
          ToggledFile: ({ index }) => ReviewMessage.ToggledFile({ index }),
          CopiedSelection: () => ReviewMessage.CopiedSelection(),
          OpenedMenu: () => ReviewMessage.CompletedNotice(),
          StartedCopy: () => ReviewMessage.CompletedNotice(),
          FailedCopy: () => ReviewMessage.FailedCopy(),
        },
        props: {
          paths: review.files.map(({ path }) => path),
          branch: review.branch,
          closed: model.closed,
        },
        fallback: () => h.span('Menus unavailable'),
      }),
      copyFailure,
    );
  },
  subscriptions: ({ model }) =>
    model.state === 'ready'
      ? [
          HtmlSubscription.shortcuts([
            ...hotkey(commands.nextFile, ReviewMessage.PressedNextFile()),
            ...hotkey(commands.previousFile, ReviewMessage.PressedPreviousFile()),
          ]),
        ]
      : [],
});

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
      batchLimit: pageBatchLimit,
      readPages: (indices: readonly number[]) =>
        client.readPages({ indices }).pipe(Effect.timeout('30 seconds')),
    };
  }),
);

export const ReviewView = ReviewViewNoDeps.pipe(
  Component.provide(Layer.merge(ReadReview.layer, pages)),
);
