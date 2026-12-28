import { ReviewDefinition } from '../../definition.ts';
import type { Ready } from '../../definition.ts';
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
  CheckedOut: ReviewDefinition.update('CheckedOut', (context, { folder }) => {
    const { model } = context;

    if (model.state !== 'ready') {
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
  FailedCheckOut: ReviewDefinition.update('FailedCheckOut', ({ model }, { _tag, ...checkingOut }) =>
    model.state === 'ready'
      ? {
          ...model,
          switcher: {
            ...model.switcher,
            // The reader went on with something else.
            checkingOut:
              model.switcher.checkingOut?.isLeft === true
                ? undefined
                : { ...checkingOut, isLeft: false },
          },
        }
      : model,
  ),
};
