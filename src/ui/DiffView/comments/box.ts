import { countLines } from '../../../core/lineRanges.ts';
import { buttonElement } from '../../../kit/controls/button.ts';
import { iconElement } from '../../../kit/icons/iconElement.ts';
import { icons } from '../../../kit/icons/icons.ts';
import { setTip } from '../../../kit/overlays/Tooltip.ts';
import { describeLines } from './lines.ts';
import type { Comment } from './lines.ts';

/** What the reader does in a box. */
interface Use {
  readonly type: (text: string) => void;
  readonly remove: () => void;
  /** Esc or Ctrl+Enter. */
  readonly leave: () => void;
  readonly focus: () => void;
  readonly blur: () => void;
  /** The pointer came or went. */
  readonly point: (over: boolean) => void;
}

/** A comment as it is drawn. */
export interface Box {
  readonly element: HTMLElement;
  readonly field: HTMLTextAreaElement;
}

const part = (tag: 'div' | 'pre', name: string, text = '') => {
  const element = document.createElement(tag);

  element.className = name;
  element.textContent = text;

  return element;
};

const finishHint = () => {
  const hint = part('div', 'commentHint');
  const key = document.createElement('kbd');

  key.className = 'keyHint';
  key.textContent = 'Esc';
  hint.append(key, 'Finish');

  return hint;
};

/** Says that the code is not what the comment was about, and shows what that was. */
const changeNotice = (was: readonly string[]) => {
  const isOne = was.length === 1 && was[0]?.includes('\n') !== true;
  const start = isOne ? 'This line changed.' : 'These lines changed.';
  const notice = part('div', 'commentChanged', start + ' You commented on:');

  notice.append(...was.map((code) => part('pre', 'commentCode', code)));

  return notice;
};

export const commentBox = (comment: Comment, use: Use): Box => {
  const element = part('div', 'comment');
  const field = document.createElement('textarea');
  const line = part('div', 'commentLine');
  const remove = buttonElement('icon', '', use.remove);
  const place = describeLines(comment);
  const isOneLine = countLines(comment.lines) === 1;

  field.className = 'commentField';
  field.value = comment.text;
  field.placeholder = 'Comment';
  field.ariaLabel = 'Comment on ' + place.replace(/^[LO]/u, (letter) => letter.toLowerCase());
  remove.append(iconElement(icons.trash));
  remove.ariaLabel = 'Delete comment';
  setTip(remove, 'Delete comment');
  line.append(field, finishHint(), remove);

  if (!isOneLine) {
    element.append(part('div', 'commentPlace', place));
  }

  if (comment.was) {
    element.append(changeNotice(comment.was));
  }

  element.append(line);

  field.addEventListener('input', () => {
    use.type(field.value);
  });

  field.addEventListener('keydown', (event) => {
    const isModified = event.ctrlKey || event.metaKey;
    const isSent = event.key === 'Enter' && isModified;
    const isDone = event.key === 'Escape' || isSent;

    // Esc first closes the suggestions of an input method.
    if (isDone && !event.isComposing) {
      event.preventDefault();
      use.leave();
    }
  });

  field.addEventListener('focus', use.focus);
  field.addEventListener('blur', use.blur);

  element.addEventListener('pointerenter', () => {
    use.point(true);
  });

  element.addEventListener('pointerleave', () => {
    use.point(false);
  });

  return { element, field };
};
