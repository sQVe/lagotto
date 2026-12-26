import { HtmlCommand } from 'effect/ui/html';

import {
  actBeside,
  goBack,
  hasLeft,
  leaveDiff,
  returnToPlace,
  setShare,
  showBeside,
  turnShare,
} from '../../beside/beside.ts';
import type { Beside } from '../../beside/beside.ts';
import type { Spot } from '../../DiffView/DiffView.ts';
import { EnterBeside, FocusDiff, MoveToArea, ReadPointed } from '../browser.ts';
import { ReviewDefinition, ReviewMessage } from '../definition.ts';
import type { Ready } from '../definition.ts';
import { goToLine, openFile } from '../moving.ts';
import { searchesAfter } from '../sending.ts';

const withBeside = (model: Ready, change: (beside: Beside) => Beside): Ready => ({
  ...model,
  beside: change(model.beside),
});

/** What the area had, or the file that the reader is at when it had none. */
const lastPlace = ({ beside, review, selected }: Ready): Beside['place'] =>
  review.files[beside.place.index] ? beside.place : { kind: 'file', index: selected };

/** Moves the diff for something in the area, which Back undoes. */
const moveDiff = (model: Ready, index: number, line: typeof Spot.Type, by: string): Ready => {
  const { beside, selected } = model;
  const next = goToLine(model, index, line);

  return hasLeft(beside, by)
    ? next
    : { ...next, act: 'leave', beside: leaveDiff(beside, selected, by) };
};

/** Goes back to where the reader was in the diff. */
const returnDiff = (model: Ready, index: number): Ready => ({
  ...openFile(withBeside(model, goBack), index),
  act: 'return',
});

/** Opens, moves and closes what is beside the diff. */
export const besidingUpdates = {
  PressedBeside: ReviewDefinition.update('PressedBeside', (context) => {
    const { model } = context;

    if (model.state !== 'ready' || model.review.files.length === 0) {
      return model;
    }

    return model.beside.open
      ? context
          .set(withBeside(model, (beside) => ({ ...beside, open: false })))
          .run(FocusDiff.make({}))
      : context
          .set(withBeside(model, (beside) => showBeside(beside, lastPlace(model))))
          .run(EnterBeside.make({}));
  }),
  ClosedBeside: ReviewDefinition.update('ClosedBeside', (context) =>
    context.model.state === 'ready'
      ? context
          .set(withBeside(context.model, (beside) => ({ ...beside, open: false })))
          .run(FocusDiff.make({}))
      : context.model,
  ),
  UncoveredDiff: ReviewDefinition.update('UncoveredDiff', ({ model }) =>
    model.state === 'ready' ? withBeside(model, (beside) => ({ ...beside, open: false })) : model,
  ),
  WentBack: ReviewDefinition.update('WentBack', (context) => {
    const { model } = context;
    const last = model.state === 'ready' ? model.beside.back.at(-1) : undefined;

    if (model.state !== 'ready' || !last) {
      return model;
    }

    const next = last.kind === 'diff' ? returnDiff(model, last.index) : withBeside(model, goBack);

    return context.set(next).run(...searchesAfter(model, next), EnterBeside.make({}));
  }),
  WentBackInDiff: ReviewDefinition.update('WentBackInDiff', (context) => {
    const { model } = context;
    const last = model.state === 'ready' ? model.beside.back.at(-1) : undefined;

    if (model.state !== 'ready' || last?.kind !== 'diff') {
      return model;
    }

    const next = returnDiff(model, last.index);

    return context.set(next).run(...searchesAfter(model, next));
  }),
  ReturnedBeside: ReviewDefinition.update('ReturnedBeside', (context) =>
    context.model.state === 'ready'
      ? context.set(withBeside(context.model, returnToPlace)).run(EnterBeside.make({}))
      : context.model,
  ),
  RequestedOpenBeside: ReviewDefinition.update('RequestedOpenBeside', (context) =>
    context
      .set(context.model)
      .run(HtmlCommand.waitForPaint(() => ReviewMessage.PressedOpenBeside())),
  ),
  PressedOpenBeside: ReviewDefinition.update('PressedOpenBeside', (context) =>
    context.set(context.model).run(ReadPointed.make({})),
  ),
  OpenedBeside: ReviewDefinition.update('OpenedBeside', (context, { index }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const wanted = index ?? model.selected;

    return model.review.files[wanted]
      ? context
          .set(withBeside(model, (beside) => showBeside(beside, { kind: 'file', index: wanted })))
          .run(EnterBeside.make({}))
      : model;
  }),
  PressedShowInDiff: ReviewDefinition.update('PressedShowInDiff', ({ model }) =>
    model.state === 'ready'
      ? withBeside(model, (beside) => actBeside(beside, 'locate', -1))
      : model,
  ),
  LocatedBeside: ReviewDefinition.update('LocatedBeside', (context, { index, line }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const next = moveDiff(model, index, { side: 'right', line }, index + ':' + line);

    return context.set(next).run(...searchesAfter(model, next));
  }),
  SteppedBeside: ReviewDefinition.update('SteppedBeside', ({ model }, { direction }) =>
    model.state === 'ready'
      ? withBeside(model, (beside) => actBeside(beside, 'step', direction))
      : model,
  ),
  TurnedWholeBeside: ReviewDefinition.update('TurnedWholeBeside', ({ model }, { index }) =>
    model.state === 'ready'
      ? withBeside(model, (beside) => actBeside(beside, 'turnWhole', index))
      : model,
  ),
  TurnedViewBeside: ReviewDefinition.update('TurnedViewBeside', ({ model }, { index }) =>
    model.state === 'ready'
      ? withBeside(model, (beside) => actBeside(beside, 'turnView', index))
      : model,
  ),
  ChangedShownBeside: ReviewDefinition.update('ChangedShownBeside', ({ model }, { file }) =>
    model.state === 'ready' ? { ...model, shownBeside: file } : model,
  ),
  CopiedBeside: ReviewDefinition.update('CopiedBeside', ({ model }) =>
    model.state === 'ready' ? withBeside(model, (beside) => actBeside(beside, 'copy', 0)) : model,
  ),
  RequestedCommentBeside: ReviewDefinition.update('RequestedCommentBeside', (context) =>
    context
      .set(context.model)
      .run(HtmlCommand.waitForPaint(() => ReviewMessage.PressedCommentBeside())),
  ),
  PressedCommentBeside: ReviewDefinition.update('PressedCommentBeside', ({ model }) =>
    model.state === 'ready'
      ? withBeside(model, (beside) => actBeside(beside, 'comment', model.selected))
      : model,
  ),
  SetShare: ReviewDefinition.update('SetShare', ({ model }, { share }) =>
    model.state === 'ready' ? withBeside(model, (beside) => setShare(beside, share)) : model,
  ),
  PressedWidth: ReviewDefinition.update('PressedWidth', ({ model }) =>
    model.state === 'ready' && model.beside.open ? withBeside(model, turnShare) : model,
  ),
  MovedArea: ReviewDefinition.update('MovedArea', (context, { direction }) =>
    context.set(context.model).run(MoveToArea.make({ direction })),
  ),
};
