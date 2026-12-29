import type { AwayBranch } from '../../../../core/t3/work.ts';
import { ReviewDefinition } from '../../definition.ts';
import type { Ready } from '../../definition.ts';
import { changeFollow } from '../connectingT3/following.ts';
import { CheckOut } from '../connectingT3/hostT3.ts';
import { goTo, noteChoice } from './goTo.ts';

/** What is on its way, without what failed. */
export const gettingStill = (
  { switcher: { checkingOut } }: Ready,
  changed: { readonly isLeft?: true } = {},
): Ready['switcher']['checkingOut'] =>
  checkingOut === undefined || checkingOut.problem !== undefined
    ? undefined
    : { ...checkingOut, ...changed };

/** The branch that the reader took because its thread is open in T3, if it is this one. */
const takenOffer = ({ t3 }: Ready, { repository, branch }: AwayBranch) => {
  const { offer } = t3.follow;

  return offer?.isTaken === true && offer.repository === repository && offer.branch === branch
    ? offer
    : undefined;
};

/** Whether the answer is about the branch that the reader last picked in the list. */
const isPicked = ({ switcher: { checkingOut } }: Ready, { repository, branch }: AwayBranch) =>
  checkingOut?.repository === repository && checkingOut.branch === branch;

/** Gets a branch here that only another computer has. */
export const checkingOutUpdates = {
  PickedAway: ReviewDefinition.update('PickedAway', (context, { _tag, ...away }) => {
    const { model } = context;

    if (model.state !== 'ready' || gettingStill(model)) {
      return model;
    }

    const checkingOut = { ...away, isLeft: false, problem: undefined };

    return context
      .set({ ...model, switcher: { ...model.switcher, checkingOut } })
      .run(CheckOut.make(away), ...noteChoice(model));
  }),
  CheckedOut: ReviewDefinition.update('CheckedOut', (context, { folder, ...away }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    if (takenOffer(model, away)) {
      const gone = goTo(changeFollow(model, { offer: undefined }), folder);

      return context.set(gone.model).run(...gone.run);
    }

    if (!isPicked(model, away)) {
      return model;
    }

    const got = { ...model, switcher: { ...model.switcher, checkingOut: undefined } };

    // The reader went on with something else. The branch is in the list from now on.
    if (!model.switcher.open || model.switcher.checkingOut?.isLeft === true) {
      return got;
    }

    const next = goTo(got, folder);

    return context.set(next.model).run(...next.run);
  }),
  FailedCheckOut: ReviewDefinition.update('FailedCheckOut', ({ model }, { _tag, ...failed }) => {
    if (model.state !== 'ready') {
      return model;
    }

    const offer = takenOffer(model, failed);

    if (offer) {
      return changeFollow(model, {
        offer: { ...offer, isTaken: false, problem: failed.problem },
      });
    }

    if (!isPicked(model, failed)) {
      return model;
    }

    // The reader went on with something else.
    const isLeft = model.switcher.checkingOut?.isLeft === true;
    const checkingOut = isLeft ? undefined : { ...failed, isLeft: false };

    return { ...model, switcher: { ...model.switcher, checkingOut } };
  }),
};
