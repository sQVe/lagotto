import { Struct } from 'effect';
import { HtmlCommand } from 'effect/ui/html';

import type { ChoiceChanges } from '../../../core/choices/choices.ts';
import { applyChanges, withoutChanges } from '../../../core/choices/choices.ts';
import { patternsIn } from '../../../core/pathPatterns/pathPatterns.ts';
import { narrow, outdate } from '../../narrowing.ts';
import { withLeft } from '../../viewed.ts';
import { CheckFont, FocusSetting, KeepFocus, LeaveSidebar, ReadFonts } from '../browser.ts';
import { ReviewDefinition, ReviewMessage } from '../definition.ts';
import type { Ready } from '../definition.ts';
import { refilter, settle } from '../moving.ts';
import { orderBy } from '../opening.ts';
import { changesNow, stillSaving } from '../projectChoices.ts';
import { choose, searchesAfter, searchesFor } from '../sending.ts';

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
    const next = settle(arranged);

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

    const changes = changesNow(model, saved);
    const unsaved = withoutChanges(model.unsaved, changes);
    const saving = stillSaving(model, changes);
    const problem = Struct.keys(unsaved).length === 0 ? undefined : model.problem;

    return { ...model, unsaved, saving, problem };
  }),
  FailedSave: ReviewDefinition.update('FailedSave', ({ model }, { message, ...failed }) => {
    if (model.state !== 'ready') {
      return model;
    }

    const changes = changesNow(model, failed);

    const others = Struct.omit(changes, ['hideAlso', 'alsoElsewhere']);

    // The reader may have chosen again since, so keep what is chosen now.
    const chosen = Struct.pick(model.choices, Struct.keys(others));
    const folders = Struct.keys(changes.elsewhere ?? {});

    const elsewhere = changes.elsewhere && {
      elsewhere: Struct.pick(model.choices.elsewhere, folders),
    };

    const hidden = patternsIn(model.choices.hide);
    const hideAlso = (changes.hideAlso ?? []).filter((pattern) => hidden.includes(pattern));

    const alsoElsewhere = Struct.keys(changes.alsoElsewhere ?? {}).map((folder) => {
      const there = patternsIn(model.choices.elsewhere[folder] ?? '');
      const patterns = changes.alsoElsewhere?.[folder] ?? [];

      return [folder, patterns.filter((pattern) => there.includes(pattern))] as const;
    });

    const added = {
      hideAlso,
      alsoElsewhere: Object.fromEntries(alsoElsewhere.filter(([, { length }]) => length > 0)),
    };

    const saving = stillSaving(model, changes);
    const unsaved = applyChanges(model.unsaved, { ...chosen, ...elsewhere, ...added });

    return { ...model, unsaved, saving, problem: message };
  }),
  ClosedProblem: ReviewDefinition.update('ClosedProblem', ({ model }) =>
    model.state === 'ready' ? { ...model, problem: undefined } : model,
  ),
  ClosedFileProblem: ReviewDefinition.update('ClosedFileProblem', ({ model }) =>
    model.state === 'ready' ? { ...model, fileProblem: undefined } : model,
  ),
  // The closed menu gives the focus back first, so that Settings can give it back to the same place.
  RequestedSettings: ReviewDefinition.update('RequestedSettings', (context, asked) =>
    context
      .set(context.model)
      .run(HtmlCommand.waitForPaint(() => ReviewMessage.OpenedSettings(asked))),
  ),
  OpenedSettings: ReviewDefinition.update('OpenedSettings', (context, { page, setting }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const { settings: before, repositories } = model;
    const here = repositories.find(({ current }) => current)?.folder;

    const settings = {
      open: true,
      page: page ?? before.page ?? ('appearance' as const),
      scope: before.open ? before.scope : here,
    };

    const { font } = model.choices;

    const checks = font === '' ? [] : [CheckFont.make({ font })];

    const focus = setting === undefined ? [] : [FocusSetting.make({ setting })];

    return context.set({ ...model, settings }).run(...checks, ...focus);
  }),
  PickedScope: ReviewDefinition.update('PickedScope', ({ model }, { scope }) =>
    model.state === 'ready' ? { ...model, settings: { ...model.settings, scope } } : model,
  ),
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
  ClosedSettings: ReviewDefinition.update('ClosedSettings', ({ model }) =>
    model.state === 'ready' ? { ...model, settings: { ...model.settings, open: false } } : model,
  ),
  LeftSidebar: ReviewDefinition.update('LeftSidebar', ({ model }) => model),
};
