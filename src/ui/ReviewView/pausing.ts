import { commands, keysOf } from '../commands.ts';
import { reachable } from '../fileSelection.ts';
import { doneIn, isWaiting } from '../viewed.ts';
import type { Ready } from './definition.ts';

interface Pause {
  readonly from: number;
  readonly direction: 1 | -1;
}

/** Whether a step goes between Review and Files. A search also has files from Done to go to. */
const leavesList = (model: Ready, { from, direction }: Pause) => {
  const files = reachable(model);
  const next = files[files.indexOf(from) + direction];
  const done = doneIn(model);

  if (next === undefined || done.has(from) || done.has(next)) {
    return false;
  }

  return model.visiting === undefined && isWaiting(model, next) !== isWaiting(model, from);
};

/** Where the reader stopped at the end of a list, while they are still there. */
export const pauseIn = (model: Ready): Ready['paused'] => {
  const { paused, selected, sequence } = model;
  const isHere = paused?.from === selected && paused.sequence === sequence;

  return isHere && leavesList(model, paused) ? paused : undefined;
};

export const describePause = ({
  direction,
}: Pick<Pause, 'direction'>): { place: string; next: string; keys: readonly string[] } =>
  direction === 1
    ? { place: 'End of Review', next: 'Files', keys: keysOf(commands.nextFile) }
    : { place: 'Start of Files', next: 'Review', keys: keysOf(commands.previousFile) };

/** A screen reader only tells what is new, so the same words need a difference that nobody sees. */
export const sayAgain = (words: string, said: string): string =>
  words === said ? words + '\u00A0' : words;

/** Stays at the end of a list and says so, unless the reader pressed the same key there before. */
export const pauseBefore = (model: Ready, direction: Pause['direction']): Ready | undefined => {
  const step = { from: model.selected, direction };

  if (!leavesList(model, step) || pauseIn(model)?.direction === direction) {
    return undefined;
  }

  const { place, next, keys } = describePause(step);
  const words = place + '. Press ' + keys.join(' ') + ' again for ' + next + '.';

  return {
    ...model,
    paused: { ...step, sequence: model.sequence },
    reached: sayAgain(words, model.reached),
  };
};
