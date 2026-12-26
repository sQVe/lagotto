import { Schema } from 'effect';

import { findFiles } from '../../core/findFiles.ts';
import { showHidden } from '../../core/hiddenCharacters.ts';
import { icons } from '../../kit/icons/icons.ts';
import type { PaletteGroup } from '../../kit/overlays/commandPalette.ts';

interface Picks<M> {
  readonly changed: (index: number) => M;
  readonly unchanged: (path: string) => M;
}

export const ChangedFile = Schema.Struct({
  path: Schema.String,
  from: Schema.optionalKey(Schema.String),
  status: Schema.String,
});

interface PickedFrom {
  readonly files: readonly (typeof ChangedFile.Type)[];
  readonly order: readonly number[];
  readonly listed: readonly number[];
  readonly selected: number;
  /** The files last jumped from, the newest first. */
  readonly recent: readonly number[];
  /** The paths last found among the files that the review leaves alone. */
  readonly unchanged: readonly string[];
}

const describePath = (path: string, marks: readonly number[]) => {
  const whole = showHidden(path);
  const letters = Array.from(whole);
  const start = letters.lastIndexOf('/') + 1;

  return {
    label: path,
    whole,
    name: letters.slice(start).join(''),
    note: letters.slice(0, Math.max(0, start - 1)).join(''),
    marks: {
      name: marks.filter((mark) => mark >= start).map((mark) => mark - start),
      note: marks.filter((mark) => mark < start - 1),
    },
    icon: icons.file,
  };
};

/**
 * The files to go to. Nothing typed starts with the last ones, so that Enter goes back. Typing also
 * finds files that the review leaves alone, below the changed ones.
 */
export const listFiles = <M>(
  { files, order, listed, selected, recent, unchanged }: PickedFrom,
  query: string,
  pick: Picks<M>,
): readonly PaletteGroup<M>[] => {
  const shown = new Set(listed);
  const alike = Map.groupBy(files, ({ path }) => path);

  const describe = ({ index, marks }: { index: number; marks: readonly number[] }) => {
    const { path = '', status } = files[index] ?? {};
    const version = status === 'D' ? 'Deleted' : 'Untracked';
    // Git lists a file twice that it stopped tracking and that is still on disk.
    const versions = (alike.get(path)?.length ?? 0) > 1 ? [version] : [];

    return {
      ...describePath(path, marks),
      label: [path, ...versions].join(' · '),
      detail: [...versions, ...(shown.has(index) ? [] : ['Hidden'])].join(' · '),
      current: index === selected && shown.has(index),
      message: pick.changed(index),
    };
  };

  const describeUnchanged = (path: string, marks: readonly number[]) => ({
    ...describePath(path, marks),
    message: pick.unchanged(path),
  });

  if (query.trim() !== '') {
    const others = unchanged.map((path) => ({ path }));
    // They can be the answer to what was typed before.
    const found = findFiles(others, Array.from(others.keys()), query);

    return [
      { name: 'Files', commands: findFiles(files, order, query).map(describe) },
      {
        name: 'Not changed',
        commands: found.map(({ index, marks }) => describeUnchanged(unchanged[index] ?? '', marks)),
      },
    ];
  }

  const last = recent.filter((index) => index !== selected);
  const others = order.filter((index) => !last.includes(index));
  const unmarked = (index: number) => describe({ index, marks: [] });

  return [
    { name: 'Recent', commands: last.map(unmarked) },
    { name: 'All files', commands: others.map(unmarked) },
  ];
};
