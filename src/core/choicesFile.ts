import { Effect, Semaphore } from 'effect';
import type { FileSystem } from 'effect';

import { defaultChoices, formatChoices, parseChoices } from './choices.ts';
import type { ChoiceChanges, Choices, SavedChoices } from './choices.ts';
import type { ReviewError } from './review.ts';
import { changeSaved, readSaved } from './savedFile.ts';
import type { SavedFile } from './savedFile.ts';

interface ReadChoices {
  readonly choices: typeof Choices.Type;
  readonly problem?: string;
}

const withHide = (hidden: Readonly<Record<string, string>>, repository: string, hide: string) => {
  const { [repository]: _, ...others } = hidden;

  return hide === '' ? others : { ...others, [repository]: hide };
};

/** The choices saved in a folder. Each host makes one, and the file's lock covers the others. */
export const savedChoices = (
  folder: string,
): {
  /** Without a repository, what is hidden in it is left out. */
  read: (repository?: string) => Effect.Effect<ReadChoices, never, FileSystem.FileSystem>;
  save: (
    changes: typeof ChoiceChanges.Type,
    repository?: string,
  ) => Effect.Effect<void, ReviewError, FileSystem.FileSystem>;
} => {
  const file: SavedFile<SavedChoices> = {
    folder,
    name: 'choices.json',
    format: { parse: parseChoices, format: formatChoices },
    empty: {},
    turn: Semaphore.makeUnsafe(1),
    words: {
      all: 'saved choices',
      one: 'choice',
      many: 'choices',
      instead: 'uses the defaults',
    },
  };

  return {
    read: Effect.fn('read')(function* (repository = '') {
      const { saved, ...rest } = yield* readSaved(file);
      const { hidden = {}, ...choices } = saved;
      const hide = hidden[repository] ?? defaultChoices.hide;

      return { choices: { ...defaultChoices, ...choices, hide }, ...rest };
    }),
    save: ({ hide, ...changes }, repository) =>
      changeSaved(file, (saved) => ({
        ...saved,
        ...changes,
        ...(hide === undefined || repository === undefined
          ? {}
          : { hidden: withHide(saved.hidden ?? {}, repository, hide) }),
      })),
  };
};
