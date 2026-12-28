import { Struct } from 'effect';
import { HtmlCommand } from 'effect/ui/html';

import type { ChoiceChanges } from '../../../core/choices/choices.ts';
import { applyChanges, projectChoices, withoutChanges } from '../../../core/choices/choices.ts';
import { patternsIn } from '../../../core/pathPatterns/pathPatterns.ts';
import { narrow, outdate } from '../../narrowing.ts';
import { withLeft } from '../../viewed.ts';
import {
  CheckFont,
  FadeSwitcher,
  FocusProject,
  FocusSetting,
  KeepFocus,
  LeaveSidebar,
  ReadFonts,
} from '../browser.ts';
import { problemsAfter } from '../choicesProblem.ts';
import { ReviewDefinition, ReviewMessage } from '../definition.ts';
import type { Ready } from '../definition.ts';
import { refilter, settle, settleFilter } from '../moving.ts';
import { orderBy } from '../opening.ts';
import { patternsByProject, projectOf, stillSaving } from '../projectChoices.ts';
import { choose, searchesAfter, searchesFor } from '../sending.ts';
import { loadDefault } from '../versions/loading.ts';
import { FindT3 } from './connectingT3/hostT3.ts';

/** Every file follows the choice for whitespace again. */
const redrawAll = (model: Ready) =>
  withLeft({ ...model, exposed: [], found: outdate(model.found) });

/** What is wrong with the editor is about the command before the change. */
const tryAgain = (model: Ready, { editor }: typeof ChoiceChanges.Type) =>
  editor === undefined ? model : { ...model, editorProblem: undefined };

const checkFont = (font: string | undefined) =>
  font === undefined ? [] : [CheckFont.make({ font })];

/** The sidebar takes the focus along when it closes, and so does the button that opens it. */
const moveFocus = (sidebar: boolean | undefined) => {
  if (sidebar === undefined) {
    return [];
  }

  return sidebar ? [KeepFocus.make({})] : [LeaveSidebar.make({})];
};

/** The branch that the reader wants as the default one of the project on screen. */
const defaultIn = (model: Ready) => model.choices.compareWith[projectOf(model)]?.trim() ?? '';

/** Looks how T3 is each time the reader opens its page. */
const lookForT3 = ({ t3 }: Ready, page: string) =>
  page === 't3' && !t3.isConnecting
    ? { t3: { ...t3, problem: undefined }, looks: [FindT3.make({})] }
    : { t3, looks: [] };

/** Changes and saves choices and settings. */
export const choosingUpdates = {
  PickedChoices: ReviewDefinition.update('PickedChoices', (context, { changes, restored }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const { chosen, save } = choose(model, changes);
    const { grouping, hide, hideAlso, hideEverywhere, hideWhitespace } = changes;
    const isHidden = [hide, hideAlso, hideEverywhere].some((hidden) => hidden !== undefined);
    const turned = hideWhitespace === undefined ? chosen : redrawAll(chosen);

    // What the reader types has to show at once, also after Show all.
    const passed = model.passed.filter(
      (place) => place !== 'everywhere' || hideEverywhere === undefined,
    );

    const sorted = grouping === undefined ? model.sorted : orderBy(model.review.files, grouping);

    const isRearranged = grouping !== undefined || isHidden;
    const arrange = isHidden ? refilter : narrow<Ready>;
    const arranged = isRearranged ? arrange(turned, { sorted, passed }) : turned;
    const next = isHidden ? settleFilter(arranged) : settle(arranged);

    // The host finds matches in the order of the tree, and in the diff that is drawn.
    const isRedrawn = isRearranged || hideWhitespace !== undefined;
    const searches = isRedrawn ? searchesFor(next) : searchesAfter(model, next);

    const focus =
      restored === undefined
        ? moveFocus(changes.sidebar)
        : [FocusSetting.make({ setting: restored })];

    return context
      .set(tryAgain(next, changes))
      .run(...searches, ...checkFont(changes.font), save, ...focus);
  }),
  SavedChoices: ReviewDefinition.update('SavedChoices', ({ model }, saved) => {
    if (model.state !== 'ready') {
      return model;
    }

    const { changes } = saved;
    const unsaved = withoutChanges(model.unsaved, changes);
    const saving = stillSaving(model, changes);
    const problem = Struct.keys(unsaved).length === 0 ? undefined : model.problem;

    return { ...model, unsaved, saving, problem, ...problemsAfter(model, changes) };
  }),
  FailedSave: ReviewDefinition.update('FailedSave', ({ model }, { message, changes }) => {
    if (model.state !== 'ready') {
      return model;
    }

    const hidden = patternsByProject(model);

    const others = Struct.omit(changes, [
      ...projectChoices,
      'hideAlso',
      'elsewhere',
      'alsoElsewhere',
    ]);

    // A newer edit may have replaced or cleared the list since the save started.
    const chosen = Struct.pick(model.choices, Struct.keys(others));
    const names = Struct.pick(model.choices.names, Struct.keys(changes.names ?? {}));

    const compareWith = Struct.pick(
      model.choices.compareWith,
      Struct.keys(changes.compareWith ?? {}),
    );

    const elsewhere = Struct.pick(hidden, Struct.keys(changes.elsewhere ?? {}));

    const alsoElsewhere = Object.entries(changes.alsoElsewhere ?? {}).flatMap(
      ([folder, patterns]) => {
        const current = patternsIn(hidden[folder] ?? '');
        const kept = patterns.filter((pattern) => current.includes(pattern));

        return kept.length === 0 ? [] : [[folder, kept] as const];
      },
    );

    const retry = {
      ...chosen,
      ...(changes.elsewhere && { elsewhere }),
      ...(changes.names && { names }),
      ...(changes.compareWith && { compareWith }),
      ...(alsoElsewhere.length > 0 && { alsoElsewhere: Object.fromEntries(alsoElsewhere) }),
    };

    const saving = stillSaving(model, changes);
    const unsaved = applyChanges(model.unsaved, retry);

    return { ...model, unsaved, saving, problem: message };
  }),
  ClosedProblem: ReviewDefinition.update('ClosedProblem', ({ model }) =>
    model.state === 'ready'
      ? { ...model, problem: undefined, choicesProblem: undefined, settingsProblem: undefined }
      : model,
  ),
  ClosedFileProblem: ReviewDefinition.update('ClosedFileProblem', ({ model }) =>
    model.state === 'ready' ? { ...model, fileProblem: undefined } : model,
  ),
  // The closed menu gives the focus back first, so that Settings can give it back to the same place.
  RequestedSettings: ReviewDefinition.update('RequestedSettings', (context, asked) => {
    const { model } = context;
    const opens = HtmlCommand.waitForPaint(() => ReviewMessage.OpenedSettings(asked));

    if (model.state !== 'ready' || !model.switcher.open) {
      return context.set(model).run(opens);
    }

    return context
      .set({ ...model, switcher: { ...model.switcher, open: false } })
      .run(FadeSwitcher.make({}), opens);
  }),
  OpenedSettings: ReviewDefinition.update(
    'OpenedSettings',
    (context, { page, setting, project }) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const { settings: before, repositories } = model;
      const here = repositories.find(({ current }) => current)?.folder;

      const settings = {
        open: true,
        page: page ?? before.page ?? ('appearance' as const),
        // Who asks for a page from outside is about to change something for what is on screen.
        scope: before.open || page === undefined ? undefined : (project ?? here),
        wasDefault: (before.open ? before.wasDefault : undefined) ?? defaultIn(model),
      };

      const { font } = model.choices;

      const checks = font === '' ? [] : [CheckFont.make({ font })];

      const focus = setting === undefined ? [] : [FocusSetting.make({ setting })];

      const { t3, looks } = lookForT3(model, settings.page);

      return context.set({ ...model, settings, t3 }).run(...checks, ...looks, ...focus);
    },
  ),
  PickedScope: ReviewDefinition.update('PickedScope', (context, { scope }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const { scope: before } = model.settings;
    const isBack = scope === undefined && before !== undefined;
    const place = isBack ? { from: before } : {};
    const focus = FocusProject.make(place);

    return context.set({ ...model, settings: { ...model.settings, scope } }).run(focus);
  }),
  FocusedFont: ReviewDefinition.update('FocusedFont', (context) => {
    const { model } = context;
    const isKnown = model.state !== 'ready' || model.fonts.length > 0;

    const reads = isKnown ? [] : [ReadFonts.make({})];

    return context.set(model).run(...reads);
  }),
  CheckedFont: ReviewDefinition.update('CheckedFont', ({ model }, { lacksFont }) =>
    model.state === 'ready' ? { ...model, lacksFont } : model,
  ),
  FoundFonts: ReviewDefinition.update('FoundFonts', ({ model }, { fonts }) =>
    model.state === 'ready' ? { ...model, fonts } : model,
  ),
  ClosedSettings: ReviewDefinition.update('ClosedSettings', (context) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const closed = { ...model, settings: { ...model.settings, open: false } };

    // Not while the reader types, because each letter names another branch.
    if (defaultIn(model) === model.settings.wasDefault) {
      return closed;
    }

    const next = loadDefault(closed);

    return context.set(next.model).run(...next.run);
  }),
  RequestedKeyboard: ReviewDefinition.update('RequestedKeyboard', (context) =>
    context.set(context.model).run(HtmlCommand.waitForPaint(() => ReviewMessage.OpenedKeyboard())),
  ),
  OpenedKeyboard: ReviewDefinition.update('OpenedKeyboard', ({ model }) =>
    model.state === 'ready' ? { ...model, keyboard: true } : model,
  ),
  ClosedKeyboard: ReviewDefinition.update('ClosedKeyboard', ({ model }) =>
    model.state === 'ready' ? { ...model, keyboard: false } : model,
  ),
  LeftSidebar: ReviewDefinition.update('LeftSidebar', ({ model }) => model),
};
