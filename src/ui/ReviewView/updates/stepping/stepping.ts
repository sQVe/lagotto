import { onlyShown, reachable } from '../../../fileSelection.ts';
import { sayAgain } from '../../../reload/announce.ts';
import { nextUnviewed } from '../../../viewed.ts';
import { WaitForNotice } from '../../browser.ts';
import { ReviewDefinition } from '../../definition.ts';
import type { Ready } from '../../definition.ts';
import {
  centerChange,
  holdForFile,
  leaveForEnd,
  leaveForFile,
  leaveVisit,
  scrollHalf,
  stepChange,
  stepFile,
} from '../../moving.ts';
import { pauseBefore, pauseIn } from '../../pausing.ts';
import { goAfter, searchesAfter } from '../../sending.ts';
import { listSteppingUpdates } from './listStepping.ts';

const pressFile = (model: Ready, direction: 1 | -1, go = leaveForFile) => {
  const paused = pauseBefore(model, direction);

  if (paused) {
    return { model: paused, run: [WaitForNotice.make({})] };
  }

  const next = go(model, direction);

  return { model: next, run: searchesAfter(model, next) };
};

/** Goes to the next or previous change or file, or place in a list. */
export const steppingUpdates = {
  ...listSteppingUpdates,
  PressedNextChange: ReviewDefinition.update('PressedNextChange', ({ model }) =>
    model.state === 'ready' ? stepChange(model, 1) : model,
  ),
  PressedPreviousChange: ReviewDefinition.update('PressedPreviousChange', ({ model }) =>
    model.state === 'ready' ? stepChange(model, -1) : model,
  ),
  PressedCenter: ReviewDefinition.update('PressedCenter', ({ model }) =>
    model.state === 'ready' ? centerChange(model) : model,
  ),
  PressedHalf: ReviewDefinition.update('PressedHalf', ({ model }, { direction }) =>
    model.state === 'ready' ? scrollHalf(model, direction) : model,
  ),
  PressedEnd: ReviewDefinition.update('PressedEnd', ({ model }, { direction }) =>
    model.state === 'ready' ? leaveForEnd(model, direction) : model,
  ),
  MistookLetter: ReviewDefinition.update('MistookLetter', ({ model }) => model),
  ReachedChange: ReviewDefinition.update('ReachedChange', ({ model }, { index, line, removed }) => {
    if (model.state !== 'ready') {
      return model;
    }

    const path = model.review.files[index]?.path ?? '';

    const place = removed ? ', removed line ' : ', line ';
    const reached = line > 0 ? path + place + line : path;

    // A screen reader only says a text that differs from the last one.
    return { ...model, reached: sayAgain(reached, model.reached) };
  }),
  PassedChanges: ReviewDefinition.update('PassedChanges', (context, { index, direction }) => {
    const { model } = context;

    // Another file can be the current one since the key was pressed.
    if (model.state !== 'ready' || index !== model.selected || onlyShown(model) !== index) {
      return model;
    }

    const act = direction === 1 ? 'first' : 'last';
    const next = stepFile(model, direction, act);

    return context.set(next).run(...searchesAfter(model, next));
  }),
  PressedNextFile: ReviewDefinition.update('PressedNextFile', (context) => {
    if (context.model.state !== 'ready') {
      return context.model;
    }

    const { model, run } = pressFile(context.model, 1);

    return context.set(model).run(...run);
  }),
  PressedPreviousFile: ReviewDefinition.update('PressedPreviousFile', (context) => {
    if (context.model.state !== 'ready') {
      return context.model;
    }

    const { model, run } = pressFile(context.model, -1);

    return context.set(model).run(...run);
  }),
  HeldFileKey: ReviewDefinition.update('HeldFileKey', (context, { direction }) => {
    // Only another press goes on from the end of a list.
    if (context.model.state !== 'ready' || pauseIn(context.model)?.direction === direction) {
      return context.model;
    }

    const { model, run } = pressFile(context.model, direction, holdForFile);

    return context.set(model).run(...run);
  }),
  SkippedFile: ReviewDefinition.update('SkippedFile', (context, { index }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const { finishing } = model;

    if (finishing?.files.includes(index) === true) {
      const { files } = finishing;
      const within = { ...model, listed: reachable(model) };
      const wasWaiting = model.waiting.includes(index);
      const to = finishing.next ?? nextUnviewed(within, index, wasWaiting) ?? index;

      const viewed = model.viewed.filter((other) => !files.includes(other));

      const { moved, searches } = goAfter({ ...model, viewed }, model, {
        act: 'visit',
        from: index,
        to,
      });

      return context.set(moved).run(...searches);
    }

    // Another file can be the current one since the key was pressed.
    if (index !== model.selected) {
      return model;
    }

    if (model.visiting === index) {
      return leaveVisit(model);
    }

    const within = { ...model, listed: reachable(model) };
    const next = nextUnviewed(within, index, false);
    const { moved, searches } = goAfter(model, model, { act: 'visit', from: index, to: next });

    return context.set(moved).run(...searches);
  }),
};
