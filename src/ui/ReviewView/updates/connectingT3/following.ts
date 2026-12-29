import type { FoundT3, OpenedThread } from '../../../../core/t3/work.ts';
import { RefocusSetting } from '../../browser.ts';
import { ReviewDefinition } from '../../definition.ts';
import type { Ready } from '../../definition.ts';
import { nextFolder } from '../../versions/loading.ts';
import { openFolder } from '../switching/goTo.ts';
import type { goTo } from '../switching/goTo.ts';
import { CheckOut, FollowT3, NoteChoice } from './hostT3.ts';

type Follow = NonNullable<(typeof FoundT3.Type)['follow']>;

export const changeFollow = (model: Ready, changes: Partial<Ready['t3']['follow']>): Ready => ({
  ...model,
  t3: { ...model.t3, follow: { ...model.t3.follow, ...changes } },
});

const forgetOffer = (model: Ready): Ready =>
  model.t3.follow.offer === undefined ? model : changeFollow(model, { offer: undefined });

/** Takes back an offer that no longer holds, such as when the thread is gone. */
export const dropOffer = (model: Ready, found: Follow | undefined): Ready => {
  const { offer } = model.t3.follow;

  // Its worktree is there before the answer that it was checked out.
  if (offer === undefined || offer.isTaken) {
    return model;
  }

  const { away } = found?.opened ?? {};
  const holds = away?.repository === offer.repository && away.branch === offer.branch;

  return holds ? model : forgetOffer(model);
};

/** Offers the branch of the open thread when only another computer has it. */
const offerAway = (model: Ready, { at, away }: OpenedThread): Ready =>
  away === undefined
    ? forgetOffer(model)
    : changeFollow(model, {
        followed: at,
        offer: { ...away, isTaken: false, problem: undefined },
      });

const nothing: OpenedThread = { at: 0 };

/** T3 can have stopped on this computer while the reader opens threads on another one. */
const isFollowing = ({ state, others = [] }: Follow) =>
  state === 'on' || others.some((other) => other.state === 'on');

/**
 * Goes to the thread that the reader opened in T3 since the last answer. The first answer only says
 * what was open before Lagotto was, and the reader stays where they left Lagotto.
 */
export const goToOpened = (
  model: Ready,
  found: Follow | undefined,
): { readonly model: Ready; readonly run: ReturnType<typeof goTo>['run'] } => {
  const { followed } = model.t3.follow;

  if (found === undefined || !isFollowing(found)) {
    return { model, run: [] };
  }

  const { opened = nothing } = found;

  if (followed === undefined) {
    // Once T3 on this computer starts, it says what was open there before Lagotto was.
    const run = found.state === 'on' ? [] : [NoteChoice.make({})];

    return { model: changeFollow(model, { followed: opened.at }), run };
  }

  // The project on screen is removed first. The next answer still has the thread.
  const isRemoving = model.load.removes !== undefined;

  if (isRemoving || opened.at <= followed) {
    return { model, run: [] };
  }

  const { at, folder } = opened;

  if (folder === undefined) {
    return { model: offerAway(model, opened), run: [] };
  }

  const next = changeFollow(model, { followed: at, offer: undefined });
  const isThere = (nextFolder(model) ?? model.review.folder) === folder;

  // After a load that was refused, only the reader may go on without what is not saved.
  return isThere
    ? { model: next, run: [] }
    : openFolder({ ...next, loadProblem: undefined }, folder);
};

/** Lets Lagotto follow the thread that is open in T3. */
export const followingUpdates = {
  WentByHand: ReviewDefinition.update('WentByHand', ({ model }, { at }) =>
    model.state === 'ready' && at > (model.t3.follow.followed ?? Infinity)
      ? changeFollow(model, { followed: at, offer: undefined })
      : model,
  ),
  TookOffer: ReviewDefinition.update('TookOffer', (context) => {
    const { model } = context;

    if (model.state !== 'ready' || !model.t3.follow.offer || model.t3.follow.offer.isTaken) {
      return model;
    }

    const { offer } = model.t3.follow;
    const { repository, branch, remote } = offer;

    return context
      .set(changeFollow(model, { offer: { ...offer, isTaken: true, problem: undefined } }))
      .run(CheckOut.make({ repository, branch, remote }));
  }),
  TypedFollowCode: ReviewDefinition.update('TypedFollowCode', ({ model }, { code }) =>
    model.state === 'ready' ? changeFollow(model, { code }) : model,
  ),
  TurnedFollow: ReviewDefinition.update('TurnedFollow', (context, { isOn }) => {
    const { model } = context;

    if (model.state !== 'ready' || model.t3.follow.isAsking) {
      return model;
    }

    const code = model.t3.follow.code.trim();
    const asked = code === '' || !isOn ? { isOn } : { isOn, code };

    return context
      .set(changeFollow(model, { isAsking: true, problem: undefined }))
      .run(FollowT3.make(asked));
  }),
  AnsweredFollow: ReviewDefinition.update('AnsweredFollow', (context, { isOn, problem }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const answered = { isAsking: false, problem };
    // The field gives way to the switch, and its button could not hold the focus meanwhile.
    const focus = model.t3.follow.code === '' ? [] : [RefocusSetting.make({ setting: 'followT3' })];

    if (isOn === undefined) {
      return context.set(changeFollow(model, answered)).run(...focus);
    }

    const state = isOn ? 'on' : 'off';
    const isAdding = isOn && model.t3.follow.state === 'on';

    const turned = changeFollow(model, {
      ...answered,
      code: '',
      state,
      offer: undefined,
      // Turning it on goes to what is open now.
      ...(!isAdding && { followed: 0 }),
    });

    return context
      .set({ ...turned, t3: { ...turned.t3, answers: model.t3.answers + 1 } })
      .run(...focus);
  }),
};
