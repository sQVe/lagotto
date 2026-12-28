import { extendTo, select, showsCurrent, turnFiles } from '../../fileSelection.ts';
import { FocusDiff, FocusSearch } from '../browser.ts';
import { ReviewDefinition } from '../definition.ts';
import {
  goToFirst,
  goToLines,
  goToNearest,
  leaveVisit,
  openFile,
  settle,
  updatedAfter,
} from '../moving.ts';
import { searchesAfter, searchesFor } from '../sending.ts';
import { replaceSelected } from '../versions/views.ts';

/** Goes to a file, or selects several. */
export const selectingUpdates = {
  // The diff can still report the file before, which must not come back in place of the next one.
  ViewedFile: ReviewDefinition.update('ViewedFile', ({ model }, { index }) =>
    model.state === 'ready' && !showsCurrent(model) && model.visiting === undefined
      ? { ...model, selected: index, updated: updatedAfter(model, index) }
      : model,
  ),
  PassedEnd: ReviewDefinition.update('PassedEnd', ({ model }, { files }) =>
    model.state === 'ready'
      ? { ...model, updated: model.updated.filter((index) => !files.includes(index)) }
      : model,
  ),
  ClickedFile: ReviewDefinition.update('ClickedFile', (context, { index }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const next = { ...openFile(model, index), anchor: [index] };

    return context.set(next).run(...searchesAfter(model, next));
  }),
  ToggledFiles: ReviewDefinition.update('ToggledFiles', (context, { files }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const turned = turnFiles(model, files);
    const isLess = turned.selection.length < model.selection.length;
    const near = isLess ? goToNearest(turned) : goToFirst(turned);
    const next = settle(near);

    return context.set(next).run(...searchesFor(next));
  }),
  ExtendedSelection: ReviewDefinition.update('ExtendedSelection', (context, { _tag, ...range }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const next = settle(goToFirst(extendTo(model, range)));

    return context.set(next).run(...searchesFor(next));
  }),
  PickedOnly: ReviewDefinition.update('PickedOnly', (context, { index }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const alone = { ...model, anchor: [index], whole: replaceSelected(model) };
    const next = settle(goToFirst(select(alone, [index])));

    return context.set(next).run(...searchesFor(next));
  }),
  ClearedSelection: ReviewDefinition.update('ClearedSelection', (context) => {
    const { model } = context;

    if (model.state === 'ready' && model.visiting !== undefined) {
      const left = leaveVisit(model);

      return context.set(left).run(...searchesAfter(model, left));
    }

    if (model.state !== 'ready' || model.selection.length === 0) {
      return model;
    }

    const next = goToNearest(select(model, []));

    return context.set(next).run(...searchesFor(next));
  }),
  ClickedClearSelection: ReviewDefinition.update('ClickedClearSelection', (context) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const isVisit = model.visiting !== undefined;
    const next = isVisit ? leaveVisit(model) : goToNearest(select(model, []));
    // The button is gone then. Escape goes on to clear a search only from its field.
    const focus = model.query === '' ? FocusDiff.make({}) : FocusSearch.make({});

    return context.set(next).run(focus, ...searchesFor(next));
  }),
  PickedFile: ReviewDefinition.update('PickedFile', (context, { index, lines }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const next = lines ? goToLines(model, index, lines) : openFile(model, index);

    return context.set(next).run(FocusDiff.make({}), ...searchesAfter(model, next));
  }),
};
