import { commands, keysOf } from '../commands.ts';
import { reachable } from '../fileSelection.ts';
import { sayAgain } from '../reload/announce.ts';
import { doneIn, isWaiting } from '../viewed.ts';
import type { Ready } from './definition.ts';

interface Pause {
  readonly from: number;
  readonly direction: 1 | -1;
}

/** Whether a step goes between the queue and Files. A search also has files from Done to go to. */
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
}: Pick<Pause, 'direction'>): {
  place: string;
  next: string;
  command: (typeof commands)['nextFile' | 'previousFile'];
} =>
  direction === 1
    ? { place: 'End of queue', next: 'Files', command: commands.nextFile }
    : { place: 'Start of Files', next: 'Queue', command: commands.previousFile };

/** Stays at the end of a list and says so, unless the reader pressed the same key there before. */
export const pauseBefore = (model: Ready, direction: Pause['direction']): Ready | undefined => {
  const step = { from: model.selected, direction };

  if (!leavesList(model, step) || pauseIn(model)?.direction === direction) {
    return undefined;
  }

  const { place, next, command } = describePause(step);
  const press = 'Press ' + keysOf(command).join(' ');
  const run = model.choices.letters ? press : 'Run ' + command.name;
  const words = place + '. ' + run + ' again for ' + next + '.';

  return {
    ...model,
    paused: { ...step, sequence: model.sequence },
    reached: sayAgain(words, model.reached),
  };
};
