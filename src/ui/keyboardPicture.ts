import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';

import { dialog, dialogFooter } from '../kit/overlays/dialog.ts';
import type { Command } from './commands.ts';
import { commands, isOneLetter, keysOf, redoWithY, searchSlash, undoLetter } from './commands.ts';

interface Pictured extends Command {
  readonly short: string;
}

interface Job {
  readonly key: string;
  /** What to do besides pressing the key once, such as holding Shift. */
  readonly how: string;
  readonly does: string;
}

interface KeyboardPicture<M> {
  readonly open: boolean;
  readonly letters: boolean;
  readonly closed: M;
}

/** Where the keys are on most keyboards. The keys to hold are there to show the place. */
const rows = [
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P', 'Backspace'],
  ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'],
  ['Shift', 'Z', 'X', 'C', 'V', 'B', 'N', 'M', ','],
  ['Ctrl', 'Space', '/', '?'],
];

const held = new Set(['Shift', 'Ctrl']);

export const picturedKeys: ReadonlySet<string> = new Set(rows.flat());

const jobOf = (command: Pictured, onMac: boolean | undefined): Job => {
  const keys = keysOf(command, onMac);
  const how = command.twice === true ? 'Twice' : keys.slice(0, -1).join('+');

  return { key: keys.at(-1) ?? '', how, does: command.short };
};

/** What each key does, the shortest way to press it first. Only the keys that work now. */
export const keyJobs = (letters: boolean, onMac?: boolean): readonly Job[] =>
  [...Object.values<Pictured>(commands), undoLetter, redoWithY, searchSlash]
    .filter((command) => letters || !isOneLetter(command))
    .map((command) => jobOf(command, onMac))
    .toSorted((one, other) => one.how.length - other.how.length);

/** A picture of the keyboard with the command on each key. */
export const keyboardPicture = <M>(
  h: Html.H<M>,
  { open, letters, closed }: KeyboardPicture<M>,
): View.Content<M> => {
  const jobs = keyJobs(letters);

  const drawJob = ({ how, does }: Job) => {
    const way = how === '' ? null : h.span.class('pictureHow').children(how, ' ');

    return h.span.class('pictureJob').children(way, does);
  };

  const drawOne = (key: string) => {
    const here = jobs.filter((job) => job.key === key);
    const isFree = here.length === 0 && !held.has(key) ? '' : undefined;

    return h.li
      .class('pictureKey')
      .attr('data-key', key)
      .attr('data-free', isFree)
      .children(h.span.class('pictureName').children(key), here.map(drawJob));
  };

  const drawKeys = () =>
    h.div
      .class('pictureKeys')
      .children(rows.map((row) => h.ul.class('pictureRow').children(row.map(drawOne))));

  const content = open ? [drawKeys(), dialogFooter(h, [])] : null;

  return dialog(h, { label: commands.keyboard.name, open, closed })
    .class('picture')
    .children(content);
};
