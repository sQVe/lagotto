import { Effect, Layer, Schema, Struct } from 'effect';
import { RpcClient } from 'effect/rpc';
import { Command, Component, Mount, UiSchema } from 'effect/ui';
import { Html, HtmlSubscription } from 'effect/ui/html';

import { ChoiceChanges, Choices } from '../core/choices.ts';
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
import { FileGrouping } from './FileGrouping.ts';
import { Logo } from './Logo.ts';
import { DrawnLayout, ViewMenu } from './ViewMenu.ts';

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
const orderBy = (files: readonly { path: string }[], grouping: (typeof Choices.Type)['grouping']) =>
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

const stepChange = <M extends { sequence: number }>(model: M, direction: 1 | -1) => ({
  ...model,
  act: 'step' as const,
  target: direction,
  sequence: model.sequence + 1,
});

const stepFile = <M extends { sequence: number; selected: number; listed: readonly number[] }>(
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
  LoadedReview: {
    review: Review,
    choices: Choices,
    problem: Schema.optionalKey(Schema.String),
  },
  FailedReview: { message: Schema.String },
  ViewedFile: { index: Schema.Int },
  ClickedFile: { index: Schema.Int },
  TypedName: { name: Schema.String },
  PickedKind: { kind: Schema.String },
  ClickedShowAll: {},
  PickedChoices: { changes: ChoiceChanges },
  SavedChoices: { changes: ChoiceChanges },
  FailedSave: { changes: ChoiceChanges, message: Schema.String },
  ClosedProblem: {},
  PressedNextChange: {},
  PressedPreviousChange: {},
  ReachedChange: { index: Schema.Int, line: Schema.Int, removed: Schema.Boolean },
  PressedNextFile: {},
  PressedPreviousFile: {},
  ToggledFile: { index: Schema.Int },
  CopiedSelection: {},
  ChangedClosed: { closed: Schema.Array(Schema.Int) },
  ChangedLayout: { layout: DrawnLayout },
  FailedCopy: {},
  CompletedNotice: {},
});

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
        Effect.all([client.readReview(), client.readChoices()], { concurrency: 'unbounded' }).pipe(
          Effect.timeout('30 seconds'),
          Effect.match({
            onSuccess: ([review, saved]) => ReviewMessage.LoadedReview({ review, ...saved }),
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

export const WaitForNotice = Command.make('WaitForNotice', { args: {}, mode: 'switch' }, () =>
  Effect.as(Effect.sleep('4 seconds'), ReviewMessage.CompletedNotice()),
);

const drawAlerts = (
  h: Html.H<typeof ReviewMessage.Type>,
  { problem, copyFailed }: { problem: string | undefined; copyFailed: boolean },
) => {
  const close = button(h, 'small', ReviewMessage.ClosedProblem()).children('Close');

  const wrong =
    problem === undefined
      ? null
      : h.div.class('alert').children(h.p.attr('role', 'alert').children(problem), close);

  const copyFailure = copyFailed
    ? h.p.class('alert').attr('role', 'alert').children('Could not copy')
    : null;

  return h.div.class('alerts').children(wrong, copyFailure);
};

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
      choices: Choices,
      /** Choices that could not be saved. They go with the next save. */
      unsaved: ChoiceChanges,
      /** What is wrong with the saved choices, until it is fixed or closed. */
      problem: Schema.UndefinedOr(Schema.String),
      order: Schema.Array(Schema.Int),
      listed: Schema.Array(Schema.Int),
      selected: Schema.Int,
      act: Schema.Literals(['jump', 'visit', 'step', 'toggle', 'copy']),
      target: Schema.Int,
      sequence: Schema.Int,
      /** The file and line of the change last jumped to, for a screen reader. */
      reached: Schema.String,
      closed: Schema.Array(Schema.Int),
      copyFailed: Schema.Boolean,
      drawn: DrawnLayout,
    }),
  ]),
  message: ReviewMessage,
}).make({
  init: (context) => context.set({ state: 'loading' }).run(ReadReview.make({})),
  update: {
    LoadedReview: (context, { review, choices, problem }) => {
      // The diff says which one it draws once it has measured its width.
      const drawn = choices.layout === 'unified' ? 'unified' : 'split';
      const files = formatFiles(review);
      const order = orderBy(files, choices.grouping);
      const first = order[0] ?? 0;

      return context.set({
        state: 'ready',
        review: { ...review, files },
        groups: countKinds(files),
        ...noFilter,
        choices,
        unsaved: {},
        problem,
        order,
        listed: order,
        selected: first,
        act: 'jump',
        target: first,
        sequence: 0,
        reached: '',
        closed: closedAtFirst(files),
        copyFailed: false,
        drawn,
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
    PressedNextChange: ({ model }) => (model.state === 'ready' ? stepChange(model, 1) : model),
    PressedPreviousChange: ({ model }) => (model.state === 'ready' ? stepChange(model, -1) : model),
    ReachedChange: ({ model }, { index, line, removed }) => {
      if (model.state !== 'ready') {
        return model;
      }

      const path = model.review.files[index]?.path ?? '';

      const place = removed ? ', removed line ' : ', line ';
      const reached = line > 0 ? path + place + line : path;

      // A screen reader only says a text that differs from the last one.
      return { ...model, reached: reached === model.reached ? reached + '\u00A0' : reached };
    },
    PressedNextFile: ({ model }) => (model.state === 'ready' ? stepFile(model, 1) : model),
    PressedPreviousFile: ({ model }) => (model.state === 'ready' ? stepFile(model, -1) : model),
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
    ChangedLayout: ({ model }, { layout }) =>
      model.state === 'ready' ? { ...model, drawn: layout } : model,
    FailedCopy: (context) =>
      context.model.state === 'ready'
        ? context.set({ ...context.model, copyFailed: true }).run(WaitForNotice.make({}))
        : context.model,
    CompletedNotice: ({ model }) =>
      model.state === 'ready' ? { ...model, copyFailed: false } : model,
    PickedChoices: (context, { changes }) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const next = { ...model, choices: { ...model.choices, ...changes }, unsaved: {} };
      const { grouping } = changes;

      const regrouped =
        grouping === undefined
          ? next
          : narrow({ ...next, order: orderBy(model.review.files, grouping) }, model);

      return context
        .set(regrouped)
        .run(SaveChoices.make({ changes: { ...model.unsaved, ...changes } }));
    },
    SavedChoices: ({ model }, { changes }) => {
      if (model.state !== 'ready') {
        return model;
      }

      const unsaved = Struct.omit(model.unsaved, Struct.keys(changes));
      const problem = Struct.keys(unsaved).length === 0 ? undefined : model.problem;

      return { ...model, unsaved, problem };
    },
    FailedSave: ({ model }, { changes, message }) => {
      if (model.state !== 'ready') {
        return model;
      }

      // The reader may have chosen again since, so keep what is chosen now.
      const chosen = Struct.pick(model.choices, Struct.keys(changes));

      return { ...model, unsaved: { ...model.unsaved, ...chosen }, problem: message };
    },
    ClosedProblem: ({ model }) =>
      model.state === 'ready' ? { ...model, problem: undefined } : model,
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

    const { review, selected, listed, choices } = model;
    const { grouping, layout, wrap, markdown, filesWidth } = choices;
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

    const width = filesWidth === undefined ? {} : { width: filesWidth };

    const resizing = ResizePanel(width).pipe(
      Mount.map((next) => ReviewMessage.PickedChoices({ changes: { filesWidth: next } })),
    );

    const detail = file
      ? h.section.class('detail').children(
          heading,
          h.p.class('reachedChange').attr('aria-live', 'polite').children(model.reached),
          DiffView(h, {
            onEmit: {
              Scrolled: ({ index }) => ReviewMessage.ViewedFile({ index }),
              ReachedChange: ({ index, line, removed }) =>
                ReviewMessage.ReachedChange({ index, line, removed }),
              ChangedClosed: ({ closed }) => ReviewMessage.ChangedClosed({ closed }),
              ChangedLayout: (changed) => ReviewMessage.ChangedLayout({ layout: changed.layout }),
              StartedCopy: () => ReviewMessage.CompletedNotice(),
              FailedCopy: () => ReviewMessage.FailedCopy(),
            },
            props: {
              files: review.files,
              listed,
              rendered: markdown === 'rendered',
              layout,
              wrap,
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
          ViewMenu(h, {
            onEmit: {
              PickedLayout: (picked) =>
                ReviewMessage.PickedChoices({ changes: { layout: picked.layout } }),
              PickedWrap: (picked) =>
                ReviewMessage.PickedChoices({ changes: { wrap: picked.wrap } }),
            },
            props: { layout, drawn: model.drawn, wrap },
            fallback: () => h.span('Cannot change the view.'),
          }),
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
              PickedGrouping: (picked) =>
                ReviewMessage.PickedChoices({ changes: { grouping: picked.grouping } }),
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
                PickedGrouping: (picked) =>
                  ReviewMessage.PickedChoices({ changes: { grouping: picked.grouping } }),
                PickedLayout: (picked) =>
                  ReviewMessage.PickedChoices({ changes: { layout: picked.layout } }),
                PickedWrap: (picked) =>
                  ReviewMessage.PickedChoices({ changes: { wrap: picked.wrap } }),
                PickedMarkdown: (picked) =>
                  ReviewMessage.PickedChoices({ changes: { markdown: picked.markdown } }),
                PickedKind: ({ kind }) => ReviewMessage.PickedKind({ kind }),
                PickedAll: () => ReviewMessage.ClickedShowAll(),
                PickedFile: ({ index }) => ReviewMessage.ClickedFile({ index }),
              },
              props: {
                grouping,
                layout,
                drawn: model.drawn,
                wrap,
                markdown,
                kinds,
                filtering,
                files: review.files,
                order: model.order,
              },
              fallback: () => h.span('Commands unavailable'),
            }),
          ),
        h.div
          .class('resizer', 'fileEdge')
          .attr('role', 'separator')
          .attr('aria-orientation', 'vertical')
          .attr('aria-label', 'Width of changed files')
          .attr('tabindex', '0')
          .onMount(resizing),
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
      drawAlerts(h, model),
    );
  },
  subscriptions: ({ model }) =>
    model.state === 'ready'
      ? [
          HtmlSubscription.shortcuts([
            ...hotkey(commands.nextChange, ReviewMessage.PressedNextChange()),
            ...hotkey(commands.previousChange, ReviewMessage.PressedPreviousChange()),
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
  Component.provide(Layer.mergeAll(ReadReview.layer, SaveChoices.layer, pages)),
);
