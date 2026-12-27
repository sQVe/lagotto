type Modifiers = Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'shiftKey'>;

const selectionKeys = new Set(['a', ' ', 'arrowup', 'arrowdown']);

export const isAdding = (event: Modifiers): boolean => event.ctrlKey || event.metaKey;

export const extendsSelection = (event: Modifiers): boolean => event.shiftKey || isAdding(event);

/** By how many places a key moves a file in a sorted list. */
export const readSortKey = (
  event: Modifiers & Pick<KeyboardEvent, 'altKey' | 'key'>,
): number | undefined => {
  const steps: Readonly<Record<string, number>> = { ArrowUp: -1, ArrowDown: 1 };
  const isSorting = isAdding(event) && event.shiftKey && !event.altKey;

  return isSorting ? steps[event.key] : undefined;
};

export const isMovingKey = (event: KeyboardEvent): boolean =>
  !extendsSelection(event) && ['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key);

/** These two go between a folder and what is in it. */
export const isReachingKey = (event: KeyboardEvent): boolean =>
  isMovingKey(event) || ['ArrowLeft', 'ArrowRight'].includes(event.key);

/** What a key does to the selection, or `nothing` when only the tree would act on it. */
export const readKey = (
  event: Modifiers & Pick<KeyboardEvent, 'key' | 'repeat'>,
): 'toggle' | 'up' | 'down' | 'nothing' | undefined => {
  const key = event.key.toLowerCase();

  if (!extendsSelection(event) || !selectionKeys.has(key)) {
    return undefined;
  }

  if (isAdding(event)) {
    return key === ' ' && !event.repeat ? 'toggle' : 'nothing';
  }

  const arrows: Readonly<Record<string, 'up' | 'down'>> = { arrowup: 'up', arrowdown: 'down' };

  return arrows[key] ?? 'nothing';
};
