import { showBeside, startAfresh } from '../../beside/beside.ts';
import { isQuiet } from '../../whitespace.ts';
import { EnterBeside, FocusDiff } from '../browser.ts';
import { ReviewDefinition } from '../definition.ts';
import type { Ready } from '../definition.ts';
import { FindSimilar } from '../host.ts';
import { moveDiff } from '../moving.ts';
import { searchesAfter } from '../sending.ts';

const askedBy = (similar: Ready['similar']) =>
  similar && 'by' in similar ? similar.by : undefined;

const showSimilar = (model: Ready, similar: Ready['similar']): Ready => {
  const by = askedBy(similar);
  const isSame = by !== undefined && by === askedBy(model.similar);
  const beside = isSame ? model.beside : startAfresh(model.beside);

  return { ...model, similar, beside: showBeside(beside, { kind: 'similar' }) };
};

/** Whether the reader has not opened something else since. */
const isWanted = ({ version, beside }: Ready, asked: number, since: number) =>
  version === asked && beside.sequence === since;

/** Finds edits like the one that the reader is at, and lists them beside the diff. */
export const comparingUpdates = {
  PressedSimilar: ReviewDefinition.update('PressedSimilar', ({ model }) =>
    model.state === 'ready'
      ? { ...model, act: 'compare', target: model.selected, sequence: model.sequence + 1 }
      : model,
  ),
  ComparedLines: ReviewDefinition.update('ComparedLines', (context, { index, lines }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const { version, order } = model;
    const hidden = new Set(model.hidden);
    const files = order.filter((file) => !hidden.has(file));
    // The lines can be in a hidden file that the reader went to.
    const quiet = [...new Set([...files, index])].filter((file) => isQuiet(model, file));
    // The same lines have the same list.
    const by = 'similar ' + JSON.stringify([index, lines]);
    const since = model.beside.sequence;

    return context
      .set(model)
      .run(FindSimilar.make({ version, by, since, index, lines, files, quiet }));
  }),
  FoundSimilar: ReviewDefinition.update(
    'FoundSimilar',
    (context, { version, by, since, similar }) => {
      const { model } = context;

      if (model.state !== 'ready' || !isWanted(model, version, since)) {
        return model;
      }

      return context
        .set(showSimilar(model, { ...similar, by, hidden: model.hidden.length, at: undefined }))
        .run(EnterBeside.make({}));
    },
  ),
  FailedSimilar: ReviewDefinition.update(
    'FailedSimilar',
    (context, { version, since, message }) => {
      const { model } = context;

      if (model.state !== 'ready' || !isWanted(model, version, since)) {
        return model;
      }

      return context.set(showSimilar(model, { problem: message })).run(EnterBeside.make({}));
    },
  ),
  ClickedSimilar: ReviewDefinition.update('ClickedSimilar', (context, { row }) => {
    const { model } = context;

    if (model.state !== 'ready' || !model.similar || 'problem' in model.similar) {
      return model;
    }

    const { similar } = model;
    const edit = [...similar.same, ...similar.other][row];

    if (!edit) {
      return model;
    }

    const chosen = { ...model, similar: { ...similar, at: row } };
    const next = moveDiff(chosen, edit.file, { side: 'right', line: edit.line }, similar.by);

    return context.set(next).run(...searchesAfter(model, next));
  }),
  ClosedSimilar: ReviewDefinition.update('ClosedSimilar', (context) => {
    const { model } = context;

    return model.state === 'ready' && model.beside.place.kind === 'similar'
      ? context.set({ ...model, beside: { ...model.beside, open: false } }).run(FocusDiff.make({}))
      : model;
  }),
};
