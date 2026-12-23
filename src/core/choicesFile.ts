import { Effect, Semaphore } from 'effect';
import type { FileSystem } from 'effect';

import { defaultChoices, formatChoices, parseChoices } from './choices.ts';
import type { ChoiceChanges, Choices } from './choices.ts';
import type { ReviewError } from './review.ts';
import { changeSaved, readSaved } from './savedFile.ts';
import type { SavedFile } from './savedFile.ts';

interface ReadChoices {
  readonly choices: typeof Choices.Type;
  readonly problem?: string;
}

/** The choices saved in a folder. Each host makes one, and the file's lock covers the others. */
export const savedChoices = (
  folder: string,
): {
  read: Effect.Effect<ReadChoices, never, FileSystem.FileSystem>;
  save: (
    changes: typeof ChoiceChanges.Type,
  ) => Effect.Effect<void, ReviewError, FileSystem.FileSystem>;
} => {
  const file: SavedFile<typeof ChoiceChanges.Type> = {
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
    read: Effect.gen(function* () {
      const { saved, ...rest } = yield* readSaved(file);

      return { choices: { ...defaultChoices, ...saved }, ...rest };
    }),
    save: (changes) => changeSaved(file, (saved) => ({ ...saved, ...changes })),
  };
};
