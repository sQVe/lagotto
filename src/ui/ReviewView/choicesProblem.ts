import { Struct } from 'effect';

import type { ChoiceChanges } from '../../core/choices/choices.ts';
import { settingsIn } from '../../core/choices/choices.ts';
import type { Ready } from './definition.ts';

type FileProblems = Pick<Ready, 'choicesProblem' | 'settingsProblem'>;

/**
 * What is wrong with the choices. A file that cannot be used can also be why a save failed. Settings
 * covers the page, so there it also says why a load, or a removal, did not go on.
 */
export const describeProblem = ({
  problem,
  choicesProblem,
  settingsProblem,
  loadProblem,
}: FileProblems & Pick<Ready, 'problem'> & Partial<Pick<Ready, 'loadProblem'>>):
  | string
  | undefined => {
  const problems = new Set([loadProblem, choicesProblem, settingsProblem, problem]);

  problems.delete(undefined);

  return problems.size === 0 ? undefined : [...problems].join(' ');
};

/** A save replaces only the files that its changes go to. */
export const problemsAfter = (
  { choicesProblem, settingsProblem }: FileProblems,
  saved: typeof ChoiceChanges.Type,
): FileProblems => {
  const settings = Struct.keys(settingsIn(saved)).length;
  const isAllSettings = Struct.keys(saved).length === settings;

  return {
    choicesProblem: isAllSettings ? choicesProblem : undefined,
    settingsProblem: settings === 0 ? settingsProblem : undefined,
  };
};
