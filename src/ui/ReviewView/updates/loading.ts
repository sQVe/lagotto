import { Schema, Struct } from 'effect';

import { FoundChanges } from '../../../core/review.ts';
import { sayNews } from '../../reload/announce.ts';
import { hasNews } from '../../reload/loadButton.ts';
import { FocusDiff, KeepFocus, LeaveRemoved, WaitForNotice } from '../browser.ts';
import { ReviewDefinition } from '../definition.ts';
import type { Ready } from '../definition.ts';
import { ReadReview, UseVersion } from '../host.ts';
import { searchesFor } from '../sending.ts';
import { listAgain, startLoad, stayHere } from '../versions/loading.ts';
import { isOtherReview, keepLeft } from '../versions/newer.ts';
import { showRead } from '../versions/views.ts';
import { closeForLoad, stopReading } from './besiding/choosingBeside.ts';
import { readShown } from './openingUnchanged.ts';

const isSameNews = Schema.toEquivalence(Schema.UndefinedOr(FoundChanges));

/** Ends a load, or a try to load, for good. */
export const withoutPick = (load: Ready['load']): Ready['load'] => ({
  ...Struct.omit(stayHere(load), ['base', 'start']),
  step: 'none',
});

/** Whether the review is faded while another branch or base loads. */
const isCovered = ({ folder, base }: Ready['load']): boolean =>
  folder !== undefined || base !== undefined;

/** Loads newer changes, and says when there are any. */
export const loadingUpdates = {
  RequestedLoad: ReviewDefinition.update('RequestedLoad', (context) => {
    const { model } = context;

    if (model.state === 'empty') {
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
      return model.state === 'ready' ? keepLeft(model, newer.review) : model;
    }

    const [loaded, closing] = closeForLoad(model, showRead(model, newer));
    // The problem says it instead.
    const next = loaded.loadProblem === undefined ? loaded : { ...loaded, reached: '' };
    const notices = next.gone === undefined ? [] : [WaitForNotice.make({})];

    // Another review is drawn from the start, and takes the focus with it.
    const isOther = isOtherReview(newer.review, model.review);
    // The button that opened the list can be gone with the branch it was about.
    const kept = newer.review.base === model.review.base ? [] : [KeepFocus.make({})];
    const focus = isOther ? [FocusDiff.make({})] : kept;

    const shown = context
      .set(next)
      .run(
        UseVersion.make({ version: newer.version }),
        ...notices,
        ...focus,
        ...closing,
        ...listAgain(next),
      );

    return isCovered(model.load) ? shown.viewTransition() : shown;
  }),
  UsedVersion: ReviewDefinition.update('UsedVersion', (context) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    return context
      .set({ ...model, used: model.version })
      .run(...searchesFor(model), ...readShown(model));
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
  LookedAgain: ReviewDefinition.update('LookedAgain', (context, { version, found }) => {
    const { model } = context;

    if (model.state !== 'ready' || model.version !== version) {
      return model;
    }

    const { newer } = model;

    // The branches to compare with are those of what is checked out.
    const bases = found.branch === newer?.branch ? model.bases : undefined;
    const listed = { ...model, bases };
    const listing = listAgain(listed);

    if (!hasNews(found)) {
      if (!newer) {
        return model;
      }

      const reached = sayNews(model, { isNew: false });

      return context.set({ ...listed, newer: undefined, reached }).run(...listing);
    }

    if (isSameNews(found, newer)) {
      return model;
    }

    const isOther = found.branch !== undefined && found.branch !== newer?.branch;
    const isNew = newer === undefined || isOther;
    const reached = isNew ? sayNews(model, { isNew }) : model.reached;

    return context.set({ ...listed, newer: found, reached }).run(...listing);
  }),
  FoundPushed: ReviewDefinition.update('FoundPushed', ({ model }, { version, pushed }) => {
    if (model.state !== 'ready' || model.version !== version) {
      return model;
    }

    const next = { ...model, pushed: pushed ?? undefined };

    return pushed?.commit === model.pushed?.commit
      ? next
      : { ...next, reached: sayNews(model, { isNew: pushed !== null }) };
  }),
  TurnedVisible: ReviewDefinition.update('TurnedVisible', ({ model }, { visible }) =>
    model.state === 'ready' ? { ...model, visible } : model,
  ),
  FailedLoad: ReviewDefinition.update('FailedLoad', (context, { version, message }) => {
    const { model } = context;

    const isAwaited =
      model.state === 'ready' && model.load.version === version && model.load.step === 'reading';

    if (!isAwaited) {
      return model;
    }

    // The review on screen is of a project that is no longer there.
    if (model.load.start) {
      const { removed } = model;

      return context
        .set({ state: 'empty', ...model.load.start, problem: message, removed })
        .run(stopReading, LeaveRemoved.make({}));
    }

    const next = { ...model, load: withoutPick(model.load), loadProblem: message, reached: '' };

    return context.set(next).run(...listAgain(next));
  }),
  ClosedLoadProblem: ReviewDefinition.update('ClosedLoadProblem', ({ model }) =>
    model.state === 'ready'
      ? { ...model, loadProblem: undefined, load: withoutPick(model.load) }
      : model,
  ),
};
