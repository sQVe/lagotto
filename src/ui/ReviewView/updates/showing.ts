import { HtmlCommand } from 'effect/ui/html';

import { editorFault } from '../../../core/editor/editor.ts';
import { outdate } from '../../narrowing.ts';
import { withLeft } from '../../viewed.ts';
import { CopyBranch, OpenFileMenu, WaitForNotice } from '../browser.ts';
import { ReviewDefinition, ReviewMessage } from '../definition.ts';
import { OpenInEditor } from '../host.ts';
import { askDiff } from '../moving.ts';
import { searchesFor } from '../sending.ts';

/** Shows more or less of the diff, and opens or copies from it. */
export const showingUpdates = {
  ToggledFile: ReviewDefinition.update('ToggledFile', ({ model }, { index }) =>
    model.state === 'ready'
      ? { ...model, act: 'toggle', target: index, sequence: model.sequence + 1 }
      : model,
  ),
  TurnedWhole: ReviewDefinition.update('TurnedWhole', ({ model }, { index }) =>
    model.state === 'ready'
      ? { ...model, act: 'turnWhole', target: index, sequence: model.sequence + 1 }
      : model,
  ),
  TurnedView: ReviewDefinition.update('TurnedView', ({ model }, { index }) =>
    model.state === 'ready'
      ? { ...model, act: 'turnView', target: index, sequence: model.sequence + 1 }
      : model,
  ),
  FoldedFiles: ReviewDefinition.update('FoldedFiles', ({ model }, { closed }) =>
    model.state === 'ready'
      ? { ...model, act: closed ? 'collapseAll' : 'expandAll', sequence: model.sequence + 1 }
      : model,
  ),
  FoldedFolders: ReviewDefinition.update('FoldedFolders', ({ model }, { closed }) =>
    model.state === 'ready'
      ? { ...model, foldFolders: { closed, sequence: model.foldFolders.sequence + 1 } }
      : model,
  ),
  ChangedFolders: ReviewDefinition.update('ChangedFolders', ({ model }, { folders }) =>
    model.state === 'ready' ? { ...model, folders } : model,
  ),
  ChangedClosed: ReviewDefinition.update('ChangedClosed', ({ model }, { closed }) =>
    model.state === 'ready' ? { ...model, closed } : model,
  ),
  ChangedShown: ReviewDefinition.update('ChangedShown', (context, { files }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const changed = new Map(files.map((file) => [file.index, file]));
    const before = new Map(model.opened.map(({ index, lines }) => [index, lines]));
    const others = model.opened.filter(({ index }) => !changed.has(index));

    const added = files.flatMap(({ index, opened: lines }) =>
      lines.length > 0 ? [{ index, lines }] : [],
    );

    const shown = model.shown.map((known, index) => {
      const now = changed.get(index);

      return now ? now.shown : known;
    });

    const views = model.views.map((known, index) => changed.get(index)?.view ?? known);

    const next = { ...model, shown, views, opened: [...others, ...added] };

    const isSame = files.every(
      ({ index, opened }) => String(before.get(index) ?? []) === String(opened),
    );

    const searches = isSame ? [] : searchesFor(next);

    return context.set(next).run(...searches);
  }),
  ChangedLayout: ReviewDefinition.update('ChangedLayout', ({ model }, { layout }) =>
    model.state === 'ready' ? { ...model, drawn: layout } : model,
  ),
  ToggledWhitespace: ReviewDefinition.update('ToggledWhitespace', (context, { index }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const { exposed } = model;
    const others = exposed.filter((other) => other !== index);
    const turned = exposed.includes(index) ? others : [...others, index];
    const next = withLeft({ ...model, exposed: turned, found: outdate(model.found) });

    return context.set(next).run(...searchesFor(next));
  }),
  CopiedSelection: ReviewDefinition.update('CopiedSelection', ({ model }) =>
    model.state === 'ready' ? askDiff(model, 'copy') : model,
  ),
  OfferedCopy: ReviewDefinition.update('OfferedCopy', ({ model }, { available }) =>
    model.state === 'ready' ? { ...model, copyable: available } : model,
  ),
  CopiedBranch: ReviewDefinition.update('CopiedBranch', (context) =>
    context.model.state === 'ready'
      ? context.run(CopyBranch.make({ branch: context.model.review.branch }))
      : context.model,
  ),
  FailedCopy: ReviewDefinition.update('FailedCopy', (context) =>
    context.model.state === 'ready'
      ? context.set({ ...context.model, copyFailed: true }).run(WaitForNotice.make({}))
      : context.model,
  ),
  CompletedNotice: ReviewDefinition.update('CompletedNotice', ({ model }) =>
    model.state === 'ready'
      ? {
          ...model,
          copyFailed: false,
          paused: undefined,
          gone: undefined,
          beside: { ...model.beside, copied: false },
        }
      : model,
  ),
  RequestedFileMenu: ReviewDefinition.update('RequestedFileMenu', (context) =>
    context.set(context.model).run(HtmlCommand.waitForPaint(() => ReviewMessage.PressedFileMenu())),
  ),
  PressedFileMenu: ReviewDefinition.update('PressedFileMenu', (context) => {
    const { model } = context;

    return model.state === 'ready' && model.listed.includes(model.selected)
      ? context.set(model).run(OpenFileMenu.make({ index: model.selected }))
      : model;
  }),
  PickedEditor: ReviewDefinition.update('PickedEditor', ({ model }, { index }) => {
    // A filter can leave the current file out, and then nobody sees which one would open.
    if (model.state !== 'ready' || (index ?? model.listed[0]) === undefined) {
      return model;
    }

    return askDiff(model, 'locate', index ?? -1);
  }),
  LocatedLine: ReviewDefinition.update('LocatedLine', (context, { index, line }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const file = model.review.files[index];

    if (file?.status === 'D') {
      return { ...model, editorProblem: file.path + ' is deleted, so no editor can open it.' };
    }

    if (editorFault(model.choices.editor) !== undefined) {
      const asked = { page: 'diff', setting: 'editor' } as const;

      return context
        .set({ ...model, editorProblem: undefined })
        .run(HtmlCommand.waitForPaint(() => ReviewMessage.OpenedSettings(asked)));
    }

    return context
      .set({ ...model, editorProblem: undefined })
      .run(OpenInEditor.make({ index, line }));
  }),
  // It comes a while after the press, and can be about an earlier file than what is wrong now.
  OpenedEditor: ReviewDefinition.update('OpenedEditor', ({ model }) => model),
  FailedEditor: ReviewDefinition.update('FailedEditor', ({ model }, { message }) =>
    model.state === 'ready' ? { ...model, editorProblem: message } : model,
  ),
  ClosedEditorProblem: ReviewDefinition.update('ClosedEditorProblem', ({ model }) =>
    model.state === 'ready' ? { ...model, editorProblem: undefined } : model,
  ),
  FocusedDiff: ReviewDefinition.update('FocusedDiff', ({ model }) => model),
};
