import { Schema } from 'effect';

import { FoundChanges } from '../../../core/review.ts';
import { sayNews } from '../../reload/announce.ts';
import { hasNews } from '../../reload/loadButton.ts';
import { FocusDiff, WaitForNotice } from '../browser.ts';
import { ReviewDefinition } from '../definition.ts';
import { ReadReview, UseVersion } from '../host.ts';
import { startLoad } from '../loading.ts';
import { showNewer } from '../newer.ts';
import { searchesFor } from '../sending.ts';
import { readShown } from './openingUnchanged.ts';

const isSameNews = Schema.toEquivalence(Schema.UndefinedOr(FoundChanges));

/** Loads newer changes, and says when there are any. */
export const loadingUpdates = {
  RequestedLoad: ReviewDefinition.update('RequestedLoad', (context) => {
    const { model } = context;

    if (model.state === 'failed') {
      return context.set({ state: 'loading' }).run(ReadReview.make({}));
    }

    if (model.state !== 'ready') {
      return model;
    }

    const next = startLoad(model);

    return context.set(next.model).run(...next.run);
  }),
  LoadedAgain: ReviewDefinition.update('LoadedAgain', (context, { _tag, ...newer }) => {
    const { model } = context;

    // A mark since then has asked for another version.
    const isAwaited =
      model.state === 'ready' &&
      model.load.step === 'reading' &&
      model.load.version === newer.version;

    if (!isAwaited) {
      return model;
    }

    const next = showNewer(model, newer);
    const notices = next.gone === undefined ? [] : [WaitForNotice.make({})];

    // Another review is drawn from the start, and takes the focus with it.
    const isOther = newer.review.branch !== model.review.branch;
    const focus = isOther ? [FocusDiff.make({})] : [];

    return context.set(next).run(UseVersion.make({ version: newer.version }), ...notices, ...focus);
  }),
  UsedVersion: ReviewDefinition.update('UsedVersion', (context) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    return context.set(model).run(...searchesFor(model), ...readShown(model));
  }),
  ClickedLoad: ReviewDefinition.update('ClickedLoad', (context) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const next = startLoad(model);

    // The button goes away with what it says, and the focus must not go with it.
    return context.set(next.model).run(...next.run, FocusDiff.make({}));
  }),
  LookedAgain: ReviewDefinition.update('LookedAgain', ({ model }, { version, found }) => {
    if (model.state !== 'ready' || model.version !== version) {
      return model;
    }

    const { newer } = model;

    if (!hasNews(found)) {
      return newer
        ? { ...model, newer: undefined, reached: sayNews(model, { isNew: false }) }
        : model;
    }

    if (isSameNews(found, newer)) {
      return model;
    }

    const isOther = found.branch !== undefined && found.branch !== newer?.branch;
    const isNew = newer === undefined || isOther;
    const reached = isNew ? sayNews(model, { isNew }) : model.reached;

    return { ...model, newer: found, reached };
  }),
  TurnedVisible: ReviewDefinition.update('TurnedVisible', ({ model }, { visible }) =>
    model.state === 'ready' ? { ...model, visible } : model,
  ),
  FailedLoad: ReviewDefinition.update('FailedLoad', ({ model }, { version, message }) =>
    model.state === 'ready' && model.load.version === version && model.load.step === 'reading'
      ? { ...model, load: { step: 'none', version }, loadProblem: message, reached: '' }
      : model,
  ),
  ClosedLoadProblem: ReviewDefinition.update('ClosedLoadProblem', ({ model }) =>
    model.state === 'ready' ? { ...model, loadProblem: undefined } : model,
  ),
};
