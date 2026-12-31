import { HtmlCommand } from 'effect/ui/html';

import { firstPick, isReady, isUnread, nextToCount, projectsOf } from '../../../switcher.ts';
import { FadeSwitcher, GoToEnd, WaitForProject } from '../../browser.ts';
import { ReviewDefinition, ReviewMessage } from '../../definition.ts';
import type { Ready } from '../../definition.ts';
import { CountLeft, FindBranches, FindProject } from '../../host.ts';
import { placeOfReader } from '../../versions/newer.ts';
import { gettingStill } from './checkingOut.ts';
import { goTo } from './goTo.ts';

const placeOf = (model: Ready) => ({
  ...placeOfReader(model),
  projects: projectsOf(model.repositories),
  work: model.work,
  newProjects: model.newProjects,
});

/** Lists the branches of every project, those of the one on screen first. */
const findBranches = (model: Ready) => {
  const { finding } = model.switcher;

  const asked = projectsOf(model.repositories)
    .toSorted((one, other) => Number(other.current) - Number(one.current))
    .map(({ folder }) => folder)
    .filter((repository) => !finding.includes(repository));

  return {
    model: { ...model, switcher: { ...model.switcher, finding: [...finding, ...asked] } },
    run: asked.map((repository) => FindBranches.make({ repository })),
  };
};

/** Lists without the project before this one when that takes long, once the open one is known. */
const waitForBefore = (model: Ready) => {
  const { switcher } = model;
  const place = placeOf(model);
  const isMissing = !isReady({ ...switcher, ...place });

  return isMissing && isReady({ ...switcher, ...place, gaveUp: true })
    ? [WaitForProject.make({ opening: switcher.opening })]
    : [];
};

/** Goes on with the work in T3. A list that shows never goes back to waiting for a project. */
export const withWork = (model: Ready, work: Ready['work']): Ready => {
  const { switcher } = model;
  const isShowing = switcher.open && isReady({ ...switcher, ...placeOf(model) });

  return { ...model, work, switcher: { ...switcher, gaveUp: isShowing || switcher.gaveUp } };
};

/** Counts one branch at a time, so that the computer stays free for the reader. */
const countNext = (model: Ready) => {
  const folder = nextToCount(model.switcher, placeOf(model));

  return folder === undefined
    ? { model, run: [] }
    : {
        model: { ...model, switcher: { ...model.switcher, counting: 'now' as const } },
        run: [CountLeft.make({ folder })],
      };
};

const searchFor = (model: Ready, query: string) => {
  const switcher = {
    ...model.switcher,
    query,
    isEntered: false,
    gaveUp: false,
    checkingOut: gettingStill(model),
  };

  const next = countNext({ ...model, switcher });
  const waits = waitForBefore({ ...model, switcher });

  return waits.length > 0 ? { model: next.model, run: waits } : next;
};

/** Fills in the name of a project, which lists its branches. */
const showBranches = (model: Ready, name: string) => {
  const next = searchFor(model, name + ' ');

  return { model: next.model, run: [...next.run, GoToEnd.make({})] };
};

/** Closes the list and adds a project that T3 has. */
const addProject = (model: Ready, folder: string) => ({
  model: { ...model, switcher: { ...model.switcher, open: false } },
  run: [FadeSwitcher.make({}), FindProject.make({ inT3: folder })],
});

/** After a project was read or failed: opens what an early Enter waited for, or counts on. */
const goOn = (model: Ready) => {
  const { switcher } = model;
  const place = placeOf(model);

  if (!isReady({ ...switcher, ...place })) {
    return { model, run: [] };
  }

  const settled = { ...model, switcher: { ...switcher, isEntered: false } };
  // The reader did not see that the open project has a problem, and would end up in another one.
  const waits = switcher.open && switcher.isEntered && switcher.problem === undefined;
  const first = waits ? firstPick(switcher, place) : undefined;

  if (first === undefined) {
    return countNext(settled);
  }

  if ('added' in first) {
    return addProject(settled, first.added);
  }

  return 'folder' in first ? goTo(settled, first.folder) : showBranches(settled, first.named);
};

/** Opens the list of branches and goes to another one. */
export const switchingUpdates = {
  RequestedSwitcher: ReviewDefinition.update('RequestedSwitcher', (context) =>
    context.set(context.model).run(HtmlCommand.waitForPaint(() => ReviewMessage.OpenedSwitcher())),
  ),
  OpenedSwitcher: ReviewDefinition.update('OpenedSwitcher', (context) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const isCounting = model.switcher.counting !== 'no';

    // What was found the last time shows until there is a newer answer.
    const switcher = {
      ...model.switcher,
      open: true,
      drawn: true,
      query: '',
      problem: undefined,
      opening: model.switcher.opening + 1,
      gaveUp: false,
      counted: [],
      counting: isCounting ? ('before' as const) : ('no' as const),
      isEntered: false,
      checkingOut: gettingStill(model, { isLeft: true }),
    };

    const next = findBranches({ ...model, switcher });

    return context.set(next.model).run(...next.run, ...waitForBefore(next.model));
  }),
  SettledIn: ReviewDefinition.update('SettledIn', (context) => {
    const { model } = context;

    if (model.state !== 'ready' || !isUnread(model.switcher)) {
      return model;
    }

    const next = findBranches(model);

    return context.set(next.model).run(...next.run);
  }),
  ClosedSwitcher: ReviewDefinition.update('ClosedSwitcher', (context) => {
    const { model } = context;

    return model.state === 'ready'
      ? context
          .set({ ...model, switcher: { ...model.switcher, open: false } })
          .run(FadeSwitcher.make({}))
      : model;
  }),
  FadedSwitcher: ReviewDefinition.update('FadedSwitcher', ({ model }) =>
    model.state === 'ready' && !model.switcher.open
      ? { ...model, switcher: { ...model.switcher, drawn: false } }
      : model,
  ),
  WaitedForProject: ReviewDefinition.update('WaitedForProject', (context, { opening }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    if (!model.switcher.open || model.switcher.opening !== opening) {
      return model;
    }

    if (isReady({ ...model.switcher, ...placeOf(model) })) {
      return model;
    }

    // The missing project might have been first. Let the reader pick from the partial list.
    const switcher = { ...model.switcher, gaveUp: true, isEntered: false };
    const next = countNext({ ...model, switcher });

    return context.set(next.model).run(...next.run);
  }),
  TypedBranch: ReviewDefinition.update('TypedBranch', (context, { query }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const next = searchFor(model, query);

    return context.set(next.model).run(...next.run);
  }),
  PickedProject: ReviewDefinition.update('PickedProject', (context, { name }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const next = showBranches(model, name);

    return context.set(next.model).run(...next.run);
  }),
  WentToEnd: ReviewDefinition.update('WentToEnd', ({ model }) => model),
  CountedLeft: ReviewDefinition.update('CountedLeft', (context, { folder, left }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const { switcher } = model;
    const others = switcher.left.filter((other) => other.folder !== folder);
    const found = left === undefined ? [] : [{ folder, left }];
    // The reader can have viewed files since a count that began before.
    const isNew = switcher.counting === 'now';
    const counted = isNew ? [...switcher.counted, folder] : switcher.counted;

    const next = countNext({
      ...model,
      switcher: {
        ...switcher,
        left: [...others, ...found],
        counted,
        counting: 'no',
      },
    });

    return context.set(next.model).run(...next.run);
  }),
  EnteredBranch: ReviewDefinition.update('EnteredBranch', ({ model }) =>
    model.state === 'ready'
      ? { ...model, switcher: { ...model.switcher, isEntered: true } }
      : model,
  ),
  FoundBranches: ReviewDefinition.update('FoundBranches', (context, { repository, found }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const { switcher } = model;
    const others = switcher.found.filter((other) => other.repository !== repository);

    const next = goOn({
      ...model,
      switcher: {
        ...switcher,
        found: [...others, { ...found, repository }],
        finding: switcher.finding.filter((other) => other !== repository),
      },
    });

    // Only the answer about the open project starts the wait, or each other one would start it again.
    const isOpen = placeOf(model).projects.some(
      ({ current, folder }) => current && folder === repository,
    );

    const isMissing = !isReady({ ...next.model.switcher, ...placeOf(next.model) });
    const waits = isOpen && isMissing ? [WaitForProject.make({ opening: switcher.opening })] : [];

    return context.set(next.model).run(...next.run, ...waits);
  }),
  FailedBranches: ReviewDefinition.update('FailedBranches', (context, { repository, message }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const { switcher, repositories } = model;
    const open = projectsOf(repositories).find(({ current }) => current);
    // A project that cannot be read must not hide the others.
    const problem = open?.folder === repository ? message : switcher.problem;

    const next = goOn({
      ...model,
      switcher: {
        ...switcher,
        found: switcher.found.filter((other) => other.repository !== repository),
        finding: switcher.finding.filter((other) => other !== repository),
        problem,
        isEntered: switcher.isEntered && switcher.query.trim() === '',
      },
    });

    return context.set(next.model).run(...next.run);
  }),
  PickedNewProject: ReviewDefinition.update('PickedNewProject', (context, { folder }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const next = addProject(model, folder);

    return context.set(next.model).run(...next.run);
  }),
  PickedBranch: ReviewDefinition.update('PickedBranch', (context, { folder }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const next = goTo(model, folder);

    return context.set(next.model).run(...next.run);
  }),
};
