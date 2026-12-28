import { Schema, Struct } from 'effect';

import { addPatterns, byName, ChoiceChanges, rename } from '../../core/choices/choices.ts';
import type { Ready, ReviewMessage } from './definition.ts';

type Changes = typeof ChoiceChanges.Type;

type Chosen = ReturnType<typeof ReviewMessage.LoadedAgain>['chosen'];

type Kept = Pick<Ready, 'choices' | 'repositories' | 'unsaved' | 'saving' | 'review'>;

const projectOf = ({ repositories, review }: Pick<Ready, 'repositories' | 'review'>) =>
  repositories.find(({ current }) => current)?.folder ?? review.repository;

/** A save can finish after the reader has changed projects. */
export const forProject = (model: Kept, { hide, hideAlso, ...others }: Changes): Changes => {
  const project = projectOf(model);

  return {
    ...others,
    ...(hide !== undefined && { elsewhere: { ...others.elsewhere, [project]: hide } }),
    ...(hideAlso && { alsoElsewhere: { ...others.alsoElsewhere, [project]: hideAlso } }),
  };
};

/** Lists the projects by the names that the reader gave them. */
export const renameAll = (
  repositories: Ready['repositories'],
  names: Ready['choices']['names'],
): Ready['repositories'] => repositories.map((one) => rename(one, names)).toSorted(byName);

export const patternsByProject = (model: Kept): Readonly<Record<string, string>> => ({
  ...model.choices.elsewhere,
  [projectOf(model)]: model.choices.hide,
});

const isSame = Schema.toEquivalence(ChoiceChanges);

export const stillSaving = (
  { saving }: Pick<Ready, 'saving'>,
  answered: Changes,
): Ready['saving'] => {
  const at = saving.findIndex((changes) => isSame(changes, answered));

  return saving.filter((_, index) => index !== at);
};

/** A save can end while a read is under way, so the names on screen are never the older ones. */
const namesFor = (
  { choices }: Pick<Kept, 'choices'>,
  chosen: Chosen,
): Ready['choices']['names'] => ({ ...chosen?.choices.names, ...choices.names });

/** A fresh read may predate a save. Replay pending edits in the order they were made. */
export const choicesFor = (
  model: Kept,
  chosen: Chosen,
): Pick<Ready, 'choices' | 'repositories'> => {
  const names = namesFor(model, chosen);
  const repositories = renameAll(chosen?.repositories ?? model.repositories, names);
  const next = repositories.find(({ current }) => current)?.folder;

  if (!chosen || next === undefined) {
    return { choices: model.choices, repositories };
  }

  const hidden = { ...chosen.choices.elsewhere, [next]: chosen.choices.hide };

  for (const changes of [...model.saving, model.unsaved]) {
    for (const [folder, patterns] of Object.entries(changes.alsoElsewhere ?? {})) {
      hidden[folder] = addPatterns(hidden[folder] ?? '', patterns);
    }

    Object.assign(hidden, changes.elsewhere);
  }

  const hide = projectOf(model) === next ? model.choices.hide : (hidden[next] ?? '');
  const elsewhere = Struct.omit(hidden, [next]);

  return { choices: { ...model.choices, hide, elsewhere, names }, repositories };
};
