import { Effect, FileSystem, Semaphore, Struct } from 'effect';

import { ReviewError } from '../review.ts';
import type { Repository } from '../review.ts';
import { changeSaved, readSaved } from '../savedFile/savedFile.ts';
import type { SavedFile } from '../savedFile/savedFile.ts';
import {
  addPatterns,
  applyChanges,
  byName,
  defaultChoices,
  formatChoices,
  formatSettings,
  oldSettingsIn,
  projectChoices,
  parseChoices,
  parseSettings,
  rename,
  settingsIn,
  withoutOldSettings,
} from './choices.ts';
import type { ChoiceChanges, Choices, SavedChoices, SavedSettings } from './choices.ts';
import { nameRepository } from './repositories.ts';

/** Where Lagotto saves things, for every repository, worktree and host. */
export interface Folders {
  /** For what only means something on this computer. */
  readonly data: string;
  /** For what the reader may want to keep with their other settings. */
  readonly config: string;
  readonly home?: string | undefined;
}

interface ReadChoices {
  readonly choices: typeof Choices.Type;
  /** By name. */
  readonly repositories: readonly (typeof Repository.Type)[];
  readonly problem?: string;
  readonly settingsProblem?: string;
}

const withHide = (hidden: Readonly<Record<string, string>>, repository: string, hide: string) => {
  const { [repository]: _, ...others } = hidden;

  return hide === '' ? others : { ...others, [repository]: hide };
};

const withRemoved = (saved: SavedChoices, removed: readonly string[]): SavedChoices => {
  const { removed: _, ...others } = saved;

  return removed.length === 0 ? others : { ...others, removed };
};

const isEmpty = (record: Readonly<Record<string, unknown>>) => Struct.keys(record).length === 0;

/** An empty name or branch puts back what Lagotto finds itself. */
const withProjects = (
  saved: SavedChoices,
  given: Pick<SavedChoices, (typeof projectChoices)[number]>,
): SavedChoices => {
  let next = saved;

  for (const choice of projectChoices) {
    const all = Object.entries({ ...saved[choice], ...given[choice] });
    const kept = Object.fromEntries(all.filter(([, value]) => value.trim() !== ''));
    const others = Struct.omit(next, [choice]);

    next = isEmpty(kept) ? others : { ...others, [choice]: kept };
  }

  return next;
};

/**
 * Share one instance per host so saves stay in order and reloads see the preceding save.
 * The file lock alone gives no ordering guarantee.
 */
export const savedChoices = ({
  data,
  config,
  home,
}: Folders): {
  /** Without a repository, what is hidden in it is left out. */
  read: (repository?: string) => Effect.Effect<ReadChoices, never, FileSystem.FileSystem>;
  save: (
    changes: typeof ChoiceChanges.Type,
    repository?: string,
  ) => Effect.Effect<void, ReviewError, FileSystem.FileSystem>;
  /** Whether the reader opened a repository. Having a choice for one is not enough. */
  hasOpened: (repository: string) => Effect.Effect<boolean, never, FileSystem.FileSystem>;
  /** Adds a repository to those that Settings lists, and forgets the ones that are gone. */
  remember: (repository: string) => Effect.Effect<void, never, FileSystem.FileSystem>;
  /** Takes a repository off the list, or puts it back. Everything else about it stays. */
  setRemoved: (
    repository: string,
    isRemoved: boolean,
  ) => Effect.Effect<void, ReviewError, FileSystem.FileSystem>;
  /** The repositories that the reader removed. */
  removed: Effect.Effect<readonly string[], never, FileSystem.FileSystem>;
  /** What the reader calls repositories. */
  names: Effect.Effect<Readonly<Record<string, string>>, never, FileSystem.FileSystem>;
  /** The branch that the reader wants as the default one of a repository. */
  findDefault: (
    repository: string,
  ) => Effect.Effect<string | undefined, never, FileSystem.FileSystem>;
  /** Moves settings that an older Lagotto saved with the choices to their own file. */
  moveSettings: Effect.Effect<void, never, FileSystem.FileSystem>;
} => {
  const instead = 'uses the defaults';
  const turn = Semaphore.makeUnsafe(1);

  const choicesFile: SavedFile<SavedChoices> = {
    folder: data,
    name: 'choices.json',
    format: { parse: parseChoices, format: formatChoices },
    empty: {},
    turn,
    words: { all: 'saved choices', one: 'choice', many: 'choices', instead },
  };

  const settingsFile: SavedFile<SavedSettings> = {
    folder: config,
    name: 'settings.json',
    format: { parse: parseSettings, format: formatSettings },
    empty: {},
    turn,
    words: { all: 'settings', one: 'setting', many: 'settings', instead },
  };

  const areThere = Effect.fn('areThere')(function* (folders: readonly string[]) {
    const files = yield* FileSystem.FileSystem;

    return yield* Effect.filter(folders, (folder) =>
      files.exists(folder).pipe(Effect.orElseSucceed(() => false)),
    ).pipe(Effect.timeoutOrElse({ duration: '2 seconds', orElse: () => Effect.succeed(folders) }));
  });

  return {
    read: Effect.fn('read')(function* (repository) {
      const [kept, settings] = yield* Effect.all(
        [readSaved(choicesFile), readSaved(settingsFile)],
        { concurrency: 'unbounded' },
      );

      const saved = withoutOldSettings(kept.saved);
      const { hidden = {}, opened = [], removed = [], ...choices } = saved;
      const { names = {} } = saved;
      const { [repository ?? '']: hide = defaultChoices.hide, ...elsewhere } = hidden;

      const known = new Set([...opened, ...Struct.keys(elsewhere)]);

      removed.forEach((folder) => known.delete(folder));
      known.delete(repository ?? '');

      const others = yield* areThere([...known]);
      const listed = repository === undefined ? others : [repository, ...others];

      const repositories = listed
        .map((folder) => {
          const { name, path } = nameRepository(folder, home);

          return rename({ folder, name, path, current: folder === repository }, names);
        })
        .toSorted(byName);

      return {
        choices: {
          ...defaultChoices,
          ...oldSettingsIn(kept.saved),
          ...settings.saved,
          ...choices,
          hide,
          elsewhere,
        },
        repositories,
        ...(kept.problem !== undefined && { problem: kept.problem }),
        ...(settings.problem !== undefined && { settingsProblem: settings.problem }),
      };
    }),
    save: Effect.fn('save')(function* (changes, repository) {
      const { hide, hideAlso, elsewhere = {}, alsoElsewhere = {}, ...given } = changes;
      const others = Struct.omit(given, projectChoices);
      const forProjects = Struct.pick(given, projectChoices);
      const settings = settingsIn(others);
      const choices = Struct.omit(others, Struct.keys(settings));
      const isHidingHere = hide !== undefined || hideAlso !== undefined;
      const isHiding = isHidingHere || !isEmpty(elsewhere) || !isEmpty(alsoElsewhere);
      const isChoosing = [choices, forProjects].some((changed) => !isEmpty(changed));

      // A review that loads again has no repository for a moment.
      if (isHidingHere && repository === undefined) {
        return yield* new ReviewError({ message: 'Reload the review.' });
      }

      const saveSettings = isEmpty(settings)
        ? Effect.void
        : changeSaved(settingsFile, (saved) => ({ ...saved, ...settings }));

      const saveChoices = changeSaved(choicesFile, (saved) => {
        let hidden = saved.hidden ?? {};

        for (const [folder, patterns] of Object.entries(alsoElsewhere)) {
          hidden = withHide(hidden, folder, addPatterns(hidden[folder] ?? '', patterns));
        }

        for (const [folder, patterns] of Object.entries(elsewhere)) {
          hidden = withHide(hidden, folder, patterns);
        }

        if (isHidingHere && repository !== undefined) {
          const before = { hide: hidden[repository] ?? defaultChoices.hide };

          hidden = withHide(hidden, repository, applyChanges(before, changes).hide);
        }

        return {
          ...withProjects(saved, forProjects),
          ...choices,
          ...(isHiding && { hidden }),
        };
      });

      // One file that cannot be saved must not stop the other.
      const settled = yield* Effect.result(saveSettings);

      if (isChoosing || isHiding) {
        yield* saveChoices;
      }

      return yield* Effect.fromResult(settled);
    }, Effect.uninterruptible),
    hasOpened: (repository) =>
      Effect.map(
        readSaved(choicesFile),
        ({ saved }) => saved.opened?.includes(repository) === true,
      ),
    remember: Effect.fn('remember')(
      function* (repository) {
        const { saved, problem } = yield* readSaved(choicesFile);
        const { opened = [], removed = [] } = saved;
        const isKnown = opened.includes(repository) && !removed.includes(repository);

        // The next choice replaces a damaged file, and this is not one.
        if (problem !== undefined || isKnown) {
          return;
        }

        const there = new Set([repository, ...(yield* areThere(opened))]);

        yield* changeSaved(choicesFile, (now) => {
          const kept = (now.opened ?? []).filter(
            (folder) => there.has(folder) || !opened.includes(folder),
          );

          return withRemoved(
            { ...now, opened: [...new Set([...kept, repository])] },
            (now.removed ?? []).filter((folder) => folder !== repository),
          );
        });
      },
      (effect) => Effect.ignore(effect),
    ),
    setRemoved: Effect.fn('setRemoved')(
      (repository, isRemoved) =>
        changeSaved(choicesFile, (now) => {
          const others = (now.removed ?? []).filter((folder) => folder !== repository);

          const removed = isRemoved ? [...others, repository] : others;

          return withRemoved(now, removed);
        }),
      (effect) => Effect.uninterruptible(effect),
    ),
    removed: Effect.map(readSaved(choicesFile), ({ saved }) => saved.removed ?? []),
    names: Effect.map(readSaved(choicesFile), ({ saved }) => saved.names ?? {}),
    findDefault: (repository) =>
      Effect.map(readSaved(choicesFile), ({ saved }) => saved.compareWith?.[repository]?.trim()),
    moveSettings: Effect.gen(function* () {
      const { saved } = yield* readSaved(choicesFile);

      if (isEmpty(oldSettingsIn(saved)) || (yield* readSaved(settingsFile)).problem !== undefined) {
        return;
      }

      // The new version keeps an older Lagotto from saving a setting that would then be lost.
      yield* changeSaved(choicesFile, (now) => now);

      const { saved: last } = yield* readSaved(choicesFile);

      yield* changeSaved(settingsFile, (now) => ({ ...oldSettingsIn(last), ...now }));
      yield* changeSaved(choicesFile, withoutOldSettings);
    }).pipe(Effect.ignore),
  };
};
