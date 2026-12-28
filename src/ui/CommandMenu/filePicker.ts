import { Schema } from 'effect';

import { findFiles } from '../../core/findFiles.ts';
import { showHidden } from '../../core/hiddenCharacters.ts';
import type { LineRange } from '../../core/lineRanges.ts';
import { icons } from '../../kit/icons/icons.ts';
import type { PaletteGroup } from '../../kit/overlays/commandPalette.ts';
import { readPlace } from './pastedPlace.ts';

/** The lines to go to, when some were typed. */
type At = Pick<ReturnType<typeof readPlace>, 'lines'>;

interface Picks<M> {
  readonly changed: (index: number, at: At) => M;
  readonly unchanged: (path: string, at: At) => M;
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
  /** The paths of what belongs to the current file. */
  readonly related: readonly string[];
}

/** What to look for among the files, without the lines. */
export const pathIn = (query: string): string => readPlace(query).path;

const describeLines = ([from, to]: LineRange) =>
  from === to ? 'Line ' + from : 'Lines ' + from + '–' + to;

/** How many recent files stay above what belongs to the current one, where the hand finds them. */
const keptRecent = 2;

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
 * The files to go to. Nothing typed starts with the last ones, so that Enter goes back, and then what
 * belongs to the current file. Typing also finds files that the review leaves alone, below the
 * changed ones.
 */
export const listFiles = <M>(
  { files, order, listed, selected, recent, unchanged, related }: PickedFrom,
  query: string,
  pick: Picks<M>,
): readonly PaletteGroup<M>[] => {
  const { path: typed, ...at } = readPlace(query);
  const told = at.lines ? [describeLines(at.lines)] : [];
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
      detail: [...told, ...versions, ...(shown.has(index) ? [] : ['Hidden'])].join(' · '),
      current: index === selected && shown.has(index),
      message: pick.changed(index, at),
    };
  };

  const describeUnchanged = (path: string, marks: readonly number[]) => ({
    ...describePath(path, marks),
    detail: told.join(''),
    message: pick.unchanged(path, at),
  });

  if (typed !== '') {
    const others = unchanged.map((path) => ({ path }));
    // They can be the answer to what was typed before.
    const found = findFiles(others, Array.from(others.keys()), typed);

    return [
      { name: 'Files', commands: findFiles(files, order, typed).map(describe) },
      {
        name: 'Not changed',
        commands: found.map(({ index, marks }) => describeUnchanged(unchanged[index] ?? '', marks)),
      },
    ];
  }

  const last = recent.filter((index) => index !== selected);
  const unmarked = (index: number) => describe({ index, marks: [] });
  const isBelow = (index: number) => !last.slice(0, keptRecent).includes(index);

  const belonging = related.flatMap((path) => {
    const changed = order.filter((index) => files[index]?.path === path);

    if (changed.length === 0) {
      return [{ index: -1, row: { ...describeUnchanged(path, []), detail: 'Not changed' } }];
    }

    return Array.from(changed.filter(isBelow), (index) => ({ index, row: unmarked(index) }));
  });

  const own = new Set(belonging.map(({ index }) => index));
  const others = order.filter((index) => !last.includes(index) && !own.has(index));
  const all = { name: 'All files', commands: others.map(unmarked) };

  if (belonging.length === 0) {
    return [{ name: 'Recent', commands: last.map(unmarked) }, all];
  }

  const earlier = last.slice(keptRecent).filter((index) => !own.has(index));
  const { name } = describePath(files[selected]?.path ?? '', []);

  return [
    { name: 'Recent', commands: last.slice(0, keptRecent).map(unmarked) },
    { name: 'Belongs to ' + name, commands: belonging.map(({ row }) => row) },
    { name: 'Earlier', commands: earlier.map(unmarked) },
    all,
  ];
};
