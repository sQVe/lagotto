import type { CommentKey } from '../../../core/choices/choices.ts';
import type { ShownComment } from '../../../core/review.ts';
import { buttonElement } from '../../../kit/controls/button.ts';
import { iconElement } from '../../../kit/icons/iconElement.ts';
import { icons } from '../../../kit/icons/icons.ts';
import { setTip } from '../../../kit/overlays/Tooltip.ts';
import { takeFiles } from './attaching.ts';
import type { AttachFile } from './attaching.ts';
import { describeLines } from './lines.ts';
import type { ReadPicture } from './markdownField/attachment.ts';
import { markdownField } from './markdownField/markdownField.ts';
import type { MarkdownField, Typed } from './markdownField/markdownField.ts';
import { isSaveKey } from './saveKey.ts';

/** Keeps files for the comments, and reads the pictures among them. */
export interface Attachments {
  readonly attach: AttachFile;
  readonly readPicture: ReadPicture;
}

/** What the reader does in a box. */
interface Use {
  readonly type: (text: string, typed: Typed) => void;
  readonly remove: () => void;
  /** Esc, Ctrl+Enter or the key that the reader chose. */
  readonly leave: () => void;
  readonly saveKey: () => typeof CommentKey.Type;
  readonly focus: () => void;
  readonly blur: () => void;
  /** The files that were attached are in the text. */
  readonly attached: () => void;
  /** The pointer came or went. */
  readonly point: (over: boolean) => void;
}

/** A comment as it is drawn. */
export interface Box {
  readonly element: HTMLElement;
  readonly field: Omit<MarkdownField, 'replace' | 'follow'>;
  /** Takes another text without reporting it. */
  readonly replace: (text: string) => void;
  /** Takes what the reader typed in another box of the same comment. */
  readonly follow: (typed: Typed, text: string) => void;
  /** Ends once no file is on its way, and is nothing when none is. */
  readonly attaching: () => Promise<void> | undefined;
  /** What went wrong with its files, or nothing. */
  readonly problem: () => string;
  readonly say: (problem: string) => void;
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

export const commentBox = (
  comment: typeof ShownComment.Type,
  use: Use,
  { attach, readPicture }: Attachments,
): Box => {
  const element = part('div', 'comment');
  const line = part('div', 'commentLine');
  const remove = buttonElement('icon', '', use.remove);
  const place = comment.kind === 'lines' ? describeLines(comment) : 'whole ' + comment.kind;

  element.toggleAttribute('data-whole', comment.kind !== 'lines');

  // The line beside the code already shows where a single stretch is.
  const isOneStretch =
    comment.kind !== 'lines'
      ? true
      : comment.lines.old.length <= 1 && comment.lines.new.length <= 1;

  remove.append(iconElement(icons.trash));
  remove.ariaLabel = 'Delete comment';
  setTip(remove, 'Delete comment');

  const placeName = part('div', 'commentPlace', place);

  placeName.hidden = isOneStretch;
  element.append(placeName);

  const notice = comment.kind === 'lines' && comment.was ? changeNotice(comment.was) : undefined;

  if (notice) {
    element.append(notice);
  }

  const noteEmpty = (text: string) => {
    element.toggleAttribute('data-empty', text.trim() === '');
  };

  const problem = part('div', 'commentProblem');

  problem.setAttribute('role', 'alert');

  const say = (text: string) => {
    problem.textContent = text;
  };

  const field = markdownField({
    text: comment.text,
    label: 'Comment on ' + place.replace(/^[LO]/u, (letter) => letter.toLowerCase()),
    describedBy: notice?.id,
    readPicture,
    type: (text, typed) => {
      noteEmpty(text);

      // A file that comes in is no answer to what went wrong with another.
      if (!element.hasAttribute('data-attaching')) {
        say('');
      }

      use.type(text, typed);
    },
  });

  const { pick, attaching } = takeFiles({
    element,
    field,
    attach,
    say,
    settled: use.attached,
  });

  const clip = buttonElement('icon', '', pick);

  clip.classList.add('commentAttach');
  clip.append(iconElement(icons.attach));
  clip.ariaLabel = 'Attach files';
  setTip(clip, 'Attach files', 'You can paste and drop them too');

  // Without the cursor in it, an empty comment would go away before the files are picked.
  clip.addEventListener('mousedown', (event) => {
    event.preventDefault();
  });

  noteEmpty(comment.text);
  line.append(field.element, cancelHint(), clip, remove);
  element.append(line, problem);
  element.addEventListener('focusin', use.focus);

  element.addEventListener('focusout', ({ relatedTarget }) => {
    const isInside = relatedTarget instanceof Node && element.contains(relatedTarget);

    if (!isInside) {
      if (document.hasFocus()) {
        say('');
      }

      use.blur();
    }
  });

  const press = (event: KeyboardEvent) => {
    const isInField = field.hasFocus();
    const isSaved = isInField && isSaveKey(event, use.saveKey());
    const isDone = event.key === 'Escape' || isSaved;
    // The key that opened the comment can still be down.
    const isHeldDown = event.repeat && field.text() === '';
    // Esc first closes the suggestions of an input method.
    const isLeaving = isDone && !event.isComposing;

    if (isHeldDown || isLeaving) {
      event.preventDefault();
      event.stopPropagation();
    }

    if (isLeaving && !isHeldDown) {
      use.leave();
    }
  };

  // Before the field, which has its own use for Enter.
  element.addEventListener('keydown', press, { capture: true });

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

  const replace = (text: string) => {
    field.replace(text);
    noteEmpty(text);
  };

  const follow = (typed: Typed, text: string) => {
    field.follow(typed, text);
    noteEmpty(text);
  };

  return {
    element,
    field,
    replace,
    follow,
    attaching,
    problem: () => problem.textContent,
    say,
    showPlace,
  };
};
