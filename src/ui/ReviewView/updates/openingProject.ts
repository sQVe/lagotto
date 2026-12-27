import { FadeSwitcher } from '../browser.ts';
import { ReviewDefinition } from '../definition.ts';
import { FindProject } from '../host.ts';
import { withoutPick } from './loading.ts';
import { goTo } from './switching.ts';

/** Opens a project from a folder that the reader picks or drops. */
export const openingProjectUpdates = {
  RequestedProject: ReviewDefinition.update('RequestedProject', (context) => {
    const { model } = context;

    return model.state === 'ready'
      ? context
          .set({ ...model, switcher: { ...model.switcher, open: false } })
          .run(FadeSwitcher.make({}), FindProject.make({}))
      : model;
  }),
  DroppedProject: ReviewDefinition.update('DroppedProject', (context, { folder }) =>
    context.set(context.model).run(FindProject.make({ dropped: folder })),
  ),
  FoundProject: ReviewDefinition.update('FoundProject', (context, { folder }) => {
    const { model } = context;

    if (model.state !== 'ready' || folder === null) {
      return model;
    }

    const { model: next, run } = goTo(model, folder);
    // It is on screen already, and an older problem is not about it. A load clears that by itself.
    const isHere = next.load.step === 'none';
    const load = withoutPick(next.load);
    const settled = isHere ? { ...next, load, loadProblem: undefined } : next;

    return context.set(settled).run(...run);
  }),
  FailedProject: ReviewDefinition.update('FailedProject', ({ model }, { message }) =>
    model.state === 'ready' ? { ...model, loadProblem: message } : model,
  ),
};
