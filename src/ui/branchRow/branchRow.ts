import type { ListedBranch } from '../../core/review.ts';
import { icons } from '../../kit/icons/icons.ts';
import type { PaletteGroup } from '../../kit/overlays/commandPalette.ts';
import type { MenuAttributes } from '../../kit/overlays/contextMenu.ts';
import { plural } from '../../kit/plural.ts';
import type { ProjectRow } from './projectRows.ts';

/** A row without what picking it does. */
type Row = Omit<PaletteGroup<never>['commands'][number], 'message'>;

const minute = 60_000;
const hour = 3_600_000;
const day = 86_400_000;
const year = 31_536_000_000;

/** How long ago something was, in as few letters as say it. */
export const ageOf = (then: number, now: number): string => {
  const age = now - then;

  const [length, unit] = [
    [year, 'y'] as const,
    [day, 'd'] as const,
    [hour, 'h'] as const,
    [minute, 'min'] as const,
  ].find(([shortest]) => age >= shortest) ?? [0, ''];

  return length === 0 ? 'now' : Math.floor(age / length) + ' ' + unit;
};

export const lastName = (folder: string): string => folder.slice(folder.lastIndexOf('/') + 1);

export const wordsOf = (query: string): readonly string[] =>
  query.toLowerCase().split(/\s+/u).filter(Boolean);

/** The letters of a name that the typed words found, counted in whole characters. */
export const marksIn = (name: string, words: readonly string[]): readonly number[] => {
  const letters = Array.from(name);
  const lowered = letters.map((letter) => letter.toLowerCase());

  const marks = words.flatMap((word) => {
    const wanted = Array.from(word);

    const start = lowered.findIndex((_, index) =>
      wanted.every((letter, offset) => lowered[index + offset] === letter),
    );

    return start === -1 ? [] : wanted.map((_, offset) => start + offset);
  });

  return Array.from(new Set(marks));
};

export const drawBranch = (
  { folder, name, remote, changed, seen, comments }: ListedBranch,
  {
    now,
    current,
    words,
    title,
  }: { now: number; current: string; words: readonly string[]; title: string | undefined },
): Row => {
  const place = lastName(folder);
  const isIn = (text: string) => words.every((word) => text.toLowerCase().includes(word));
  const found = isIn(name + ' ' + place) ? place : (title ?? place);
  const isByName = isIn(name);
  const age = ageOf(changed, now);
  // The page itself says when the one on screen has newer changes.
  const isNew = seen?.isOutdated === true && folder !== current;

  return {
    id: folder,
    label: folder,
    name,
    ...(isByName ? {} : { note: found }),
    marks: { name: marksIn(name, words), note: isByName ? [] : marksIn(found, words) },
    icon: icons.branch,
    ...(isNew && { mark: 'Changed since you were here' }),
    ...(comments > 0 && {
      count: { icon: icons.comments, number: comments, says: plural(comments, 'comment') },
    }),
    detail: remote === 'deleted' ? 'Remote deleted · ' + age : age,
    current: folder === current,
  };
};

/** A project to go to, by its last review when there is one. */
export const drawProject = <M>(
  { project: { folder, current }, last }: ProjectRow,
  {
    heading,
    now,
    words,
    ...rest
  }: {
    readonly heading: string;
    readonly now: number;
    readonly words: readonly string[];
    readonly menu: MenuAttributes | undefined;
    readonly message: M;
  },
): PaletteGroup<M>['commands'][number] => {
  const goesOn = last && drawBranch(last, { now, current: '', words: [], title: undefined });
  // A search can find branches of it too, so its row says what is different about it.
  const verb = words.length > 0 ? 'Continue ' : '';

  return {
    detail: 'Show branches',
    ...goesOn,
    ...(last && { note: verb + last.name, keepsNote: true }),
    id: 'project\n' + folder,
    label: folder,
    name: heading,
    marks: { name: marksIn(heading, words), note: [] },
    icon: icons.folder,
    current,
    ...rest,
  };
};
