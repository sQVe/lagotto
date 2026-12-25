import type { CommentKey } from '../../../core/choices/choices.ts';

type Pressed = Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'metaKey'>;

/** Whether a key saves a comment, and does not start a new line in it. */
export const isSaveKey = (pressed: Pressed, wanted: typeof CommentKey.Type): boolean => {
  const isModified = pressed.ctrlKey || pressed.metaKey;
  const isWanted = pressed.shiftKey === (wanted === 'shiftEnter');
  const isHeldRight = isModified || isWanted;

  return pressed.key === 'Enter' && isHeldRight;
};
