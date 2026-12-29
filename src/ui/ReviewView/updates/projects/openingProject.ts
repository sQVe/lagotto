import { FadeSwitcher } from '../../browser.ts';
import { ReviewDefinition } from '../../definition.ts';
import { FindProject, ReadReview } from '../../host.ts';
import { withoutPick } from '../loading.ts';
import { goTo } from '../switching/goTo.ts';

/** Opens a project from a folder that the reader picks or drops. */
export const openingProjectUpdates = {
  RequestedProject: ReviewDefinition.update('RequestedProject', (context) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return context.set(model).run(FindProject.make({}));
    }

    return context
      .set({
        ...model,
        switcher: { ...model.switcher, open: false },
        settings: { ...model.settings, open: false },
      })
      .run(FadeSwitcher.make({}), FindProject.make({}));
  }),
  DroppedProject: ReviewDefinition.update('DroppedProject', (context, { folder }) =>
    context.model.state === 'loading'
      ? context.set({ state: 'loading', opensNext: folder })
      : context.set(context.model).run(FindProject.make({ dropped: folder })),
  ),
  FoundProject: ReviewDefinition.update('FoundProject', (context, { folder }) => {
    const { model } = context;

    if (folder === null) {
      return model;
    }

    if (model.state === 'empty') {
      return context.set({ state: 'loading' }).run(ReadReview.make({ folder }));
    }

    if (model.state !== 'ready') {
      return model;
    }

    const { model: next, run } = goTo(model, folder);
    // It is on screen already, and an older problem is not about it. A load clears that by itself.
    const isHere = next.load.step === 'none';
    const load = withoutPick(next.load);
    const settled = isHere ? { ...next, load, loadProblem: undefined } : next;

    return context.set(settled).run(...run);
  }),
  FailedProject: ReviewDefinition.update('FailedProject', ({ model }, { message }) => {
    if (model.state === 'empty') {
      return { ...model, problem: message };
    }

    return model.state === 'ready' ? { ...model, loadProblem: message } : model;
  }),
};
