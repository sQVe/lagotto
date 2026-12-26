import { Schema, Struct } from 'effect';

import { addPatterns, applyChanges, ChoiceChanges } from '../../core/choices/choices.ts';
import type { Ready, ReviewMessage } from './definition.ts';

type Changes = typeof ChoiceChanges.Type;

type Kept = Pick<Ready, 'choices' | 'repositories' | 'unsaved' | 'saving'>;

/** The Git folder of the project on screen, once the host has read the choices. */
export const openProject = ({ repositories }: Pick<Ready, 'repositories'>): string | undefined =>
  repositories.find(({ current }) => current)?.folder;

/** Says what is hidden in a project by its name. */
const nameHidden = ({ hide, hideAlso, ...others }: Changes, project: string): Changes => ({
  ...others,
  ...(hide !== undefined && { elsewhere: { ...others.elsewhere, [project]: hide } }),
  ...(hideAlso && { alsoElsewhere: { ...others.alsoElsewhere, [project]: hideAlso } }),
});

/** Says what is hidden in the project on screen without its name. */
const unnameHidden = (changes: Changes, project: string): Changes => {
  const { [project]: hide, ...elsewhere } = changes.elsewhere ?? {};
  const { [project]: hideAlso, ...alsoElsewhere } = changes.alsoElsewhere ?? {};

  return {
    ...Struct.omit(changes, ['elsewhere', 'alsoElsewhere']),
    ...(Struct.keys(elsewhere).length > 0 && { elsewhere }),
    ...(Struct.keys(alsoElsewhere).length > 0 && { alsoElsewhere }),
    ...(hide !== undefined && { hide }),
    ...(hideAlso && { hideAlso }),
  };
};

/** Changes that were made in a project, as they are for the one on screen. */
export const changesNow = (
  model: Pick<Ready, 'repositories'>,
  { changes, project }: { readonly changes: Changes; readonly project?: string | undefined },
): Changes => {
  const now = openProject(model);
  const named = project === undefined ? changes : nameHidden(changes, project);

  return now === undefined ? changes : unnameHidden(named, now);
};

const isSame = Schema.toEquivalence(ChoiceChanges);

/** What is still being saved once some changes are answered. Equal ones are the same to the host. */
export const stillSaving = (
  { saving }: Pick<Ready, 'saving'>,
  answered: Changes,
): Ready['saving'] => {
  const at = saving.findIndex((changes) => isSame(changes, answered));

  return saving.filter((_, index) => index !== at);
};

/**
 * The choices once another review opens. What the reader hides belongs to a project, and the rest to
 * the window. What is not saved, or is still being saved, wins over what the host read.
 */
export const choicesFor = (
  model: Kept,
  chosen: ReturnType<typeof ReviewMessage.LoadedAgain>['chosen'],
): Kept => {
  const { choices } = model;
  const left = openProject(model);
  const next = chosen && openProject(chosen);

  const isHere = next === undefined || left === next;

  if (!chosen || left === undefined || isHere) {
    return Struct.pick(model, ['choices', 'repositories', 'unsaved', 'saving']);
  }

  const { repositories } = chosen;
  const now = (changes: Changes) => changesNow({ repositories }, { changes, project: left });
  const saving = model.saving.map((changes) => now(changes));
  const unsaved = now(model.unsaved);
  const pending = saving.reduce((all, changes) => applyChanges(all, changes), unsaved);
  const elsewhere = { ...chosen.choices.elsewhere };

  for (const [folder, patterns] of Object.entries(pending.alsoElsewhere ?? {})) {
    elsewhere[folder] = addPatterns(elsewhere[folder] ?? '', patterns);
  }

  const read = { ...choices, hide: chosen.choices.hide, elsewhere };
  const hidden = Struct.pick(pending, ['hide', 'hideAlso', 'elsewhere']);

  return {
    choices: applyChanges(read, hidden),
    repositories,
    unsaved,
    saving,
  };
};
