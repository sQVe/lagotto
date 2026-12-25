import type { CommentKey } from '../../../core/choices/choices.ts';
import { buttonElement } from '../../../kit/controls/button.ts';
import { iconElement } from '../../../kit/icons/iconElement.ts';
import { icons } from '../../../kit/icons/icons.ts';
import { setTip } from '../../../kit/overlays/Tooltip.ts';
import { describeLines } from './lines.ts';
import type { Comment } from './lines.ts';
import { isSaveKey } from './saveKey.ts';
import { textHistory } from './textHistory.ts';
import type { Snapshot } from './textHistory.ts';

/** What the reader does in a box. */
interface Use {
  readonly type: (text: string) => void;
  readonly remove: () => void;
  /** Esc, Ctrl+Enter or the key that the reader chose. */
  readonly leave: () => void;
  readonly saveKey: () => typeof CommentKey.Type;
  readonly focus: () => void;
  readonly blur: () => void;
  /** The pointer came or went. */
  readonly point: (over: boolean) => void;
}

/** A comment as it is drawn. */
export interface Box {
  readonly element: HTMLElement;
  readonly field: HTMLTextAreaElement;
  /** Says whether the box is under another line than its own, because that one is hidden. */
  readonly showPlace: (isElsewhere: boolean) => void;
}

const part = (tag: 'div' | 'pre', name: string, text = ''): HTMLElement => {
  const element: HTMLElement = document.createElement(tag);

  element.className = name;
  element.textContent = text;

  return element;
};

const cancelHint = () => {
  const hint = part('div', 'commentHint');
  const key = document.createElement('kbd');

  key.className = 'keyHint';
  key.textContent = 'Esc';
  hint.append(key, 'to cancel');

  return hint;
};

/** Says that the code is not what the comment was about, and shows what that was. */
const changeNotice = (was: readonly string[]) => {
  const isOne = was.length === 1 && was[0]?.includes('\n') !== true;
  const start = isOne ? 'This line changed.' : 'These lines changed.';
  const notice = part('div', 'commentChanged', start + ' You commented on:');

  notice.id = 'comment-' + crypto.randomUUID();

  notice.append(...was.map((code) => part('pre', 'commentCode', code)));

  return notice;
};

/** Which way a key goes through the history of a text. */
const historyKey = (event: KeyboardEvent): 'undo' | 'redo' | undefined => {
  const isLatin = /^[a-z]$/iu.test(event.key);
  // Greek or Cyrillic letters share the keys of Latin ones.
  const key = (isLatin ? event.key : event.code.replace('Key', '')).toLowerCase();
  const isShortcut = event.ctrlKey || event.metaKey;

  // Some systems report AltGr, which types a letter, as Ctrl and Alt.
  if (!isShortcut || event.altKey) {
    return undefined;
  }

  if (key === 'z') {
    return event.shiftKey ? 'redo' : 'undo';
  }

  return key === 'y' && event.ctrlKey ? 'redo' : undefined;
};

const historyInput = new Map<string, 'undo' | 'redo'>([
  ['historyUndo', 'undo'],
  ['historyRedo', 'redo'],
]);

const keepHistory = (field: HTMLTextAreaElement, type: (text: string) => void) => {
  const history = textHistory();

  const now = (): Snapshot => ({
    text: field.value,
    from: field.selectionStart,
    to: field.selectionEnd,
  });

  const go = (way: 'undo' | 'redo') => {
    const snapshot = history[way](now());

    if (snapshot) {
      field.value = snapshot.text;
      field.setSelectionRange(snapshot.from, snapshot.to);
      type(snapshot.text);
    }
  };

  // An input method changes the text many times before the reader has chosen a word.
  field.addEventListener('compositionstart', (event) => {
    history.record(now(), { type: event.type, at: event.timeStamp });
  });

  field.addEventListener('beforeinput', (event) => {
    const { inputType } = event;

    const way = historyInput.get(inputType);

    if (way) {
      event.preventDefault();
      go(way);
    } else if (!event.isComposing) {
      history.record(now(), { type: inputType, at: event.timeStamp });
    }
  });

  field.addEventListener('keydown', (event) => {
    const way = historyKey(event);

    if (way) {
      event.preventDefault();
      go(way);
    }
  });
};

export const commentBox = (comment: Comment, use: Use): Box => {
  const element = part('div', 'comment');
  const field = document.createElement('textarea');
  const line = part('div', 'commentLine');
  const remove = buttonElement('icon', '', use.remove);
  const place = describeLines(comment);
  // The line beside the code already shows where a single stretch is.
  const isOneStretch = comment.lines.old.length <= 1 && comment.lines.new.length <= 1;

  field.className = 'commentField';
  field.value = comment.text;
  field.placeholder = 'Comment';
  field.ariaLabel = 'Comment on ' + place.replace(/^[LO]/u, (letter) => letter.toLowerCase());
  remove.append(iconElement(icons.trash));
  remove.ariaLabel = 'Delete comment';
  setTip(remove, 'Delete comment');
  line.append(field, cancelHint(), remove);

  const placeName = part('div', 'commentPlace', place);

  placeName.hidden = isOneStretch;
  element.append(placeName);

  if (comment.was) {
    const notice = changeNotice(comment.was);

    field.setAttribute('aria-describedby', notice.id);
    element.append(notice);
  }

  element.append(line);

  field.addEventListener('input', () => {
    use.type(field.value);
  });

  keepHistory(field, use.type);

  element.addEventListener('keydown', (event) => {
    // The key that opened the comment can still be down.
    if (event.repeat && field.value === '') {
      event.preventDefault();

      return;
    }

    const isInField = event.target === field;
    const isSaved = isInField && isSaveKey(event, use.saveKey());
    const isDone = event.key === 'Escape' || isSaved;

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

  const showPlace = (isElsewhere: boolean) => {
    placeName.hidden = isOneStretch && !isElsewhere;
    element.toggleAttribute('data-elsewhere', isElsewhere);
  };

  return { element, field, showPlace };
};
