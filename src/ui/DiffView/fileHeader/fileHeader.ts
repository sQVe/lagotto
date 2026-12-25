import { buttonElement } from '../../../kit/controls/button.ts';
import { checkboxElement } from '../../../kit/controls/checkbox.ts';
import { toggleElement } from '../../../kit/controls/toggle.ts';
import { iconElement } from '../../../kit/icons/iconElement.ts';
import { icons } from '../../../kit/icons/icons.ts';
import { setMenu } from '../../../kit/overlays/contextMenu.ts';
import { setTip } from '../../../kit/overlays/Tooltip.ts';
import { plural } from '../../../kit/plural.ts';
import { sinceWords } from '../../../kit/sinceWords.ts';
import { pixels, rowHeights } from '../../../kit/style/rowHeights.ts';
import { wholeActions } from '../gaps/gaps.ts';
import type { Shown } from '../gaps/gaps.ts';
import { commandKeys, moveKeys } from './shortcut.ts';

interface Header {
  index: number;
  file: {
    path: string;
    label: string;
    note?: string;
    additions: number;
    deletions: number;
    markdown?: boolean;
    image?: boolean;
    picture?: boolean;
  };
}

export type FileState = 'outdated' | 'settled' | 'updated' | keyof typeof sinceWords;

interface Actions {
  rendered: boolean;
  failed: boolean;
  hidden: boolean;
  /** How much of the file is on screen, when the diff hides some of it. */
  shown: Shown | undefined;
  viewed: boolean;
  /** What to say about the version of the file. */
  state: FileState | undefined;
  /** Whether the file waits in Review, and whether it is the last one there. */
  waiting: boolean;
  last: boolean;
  /** How many changed lines are left, when some are viewed. */
  left: number | undefined;
  /** What happens to whitespace changes, when the file has any that can hide. */
  whitespace: 'hidden' | 'shown' | undefined;
  view: (index: number) => void;
  turnReview: (index: number) => void;
  putOff: (index: number) => void;
  turnWhitespace: (index: number) => void;
  turnWhole: (index: number) => void;
  switchMode: (index: number, rich: boolean) => void;
}

const states: Record<FileState, { text: string; tip: string; detail?: string }> = {
  outdated: {
    text: 'Out of date',
    tip: 'Changed since you loaded',
    detail: 'You are reading an older version',
  },
  settled: {
    text: 'Out of date',
    tip: 'Changed since you loaded',
    detail: 'It no longer differs from the base',
  },
  viewed: { text: sinceWords.viewed, tip: sinceWords.viewed },
  cleared: { text: sinceWords.cleared, tip: sinceWords.cleared },
  updated: { text: 'Updated', tip: 'Came with the changes you loaded' },
};

export const countLines = ({
  additions,
  deletions,
}: Pick<Header['file'], 'additions' | 'deletions'>): {
  kind: string;
  text: string;
  words: string;
}[] =>
  [
    { kind: 'added', sign: '+', lines: additions },
    { kind: 'removed', sign: '−', lines: deletions },
  ]
    .filter(({ lines }) => lines > 0)
    .map(({ kind, sign, lines }) => ({
      kind,
      text: sign + lines,
      words: plural(lines, 'line') + ' ' + kind,
    }));

export const splitPath = (path: string): { folder: string; name: string } => {
  const start = path.lastIndexOf('/') + 1;

  return { folder: path.slice(0, start), name: path.slice(start) };
};

const span = (className: string, text = '') => {
  const element = document.createElement('span');

  element.className = className;
  element.textContent = text;

  return element;
};

const pathElement = (path: string) => {
  const element = span('filePath');
  const { folder, name } = splitPath(path);

  element.append(span('fileFolder', folder), span('fileName', name));

  return element;
};

const noteElement = (note: string) => {
  const element = span('fileNote', note);

  setTip(element, note);

  return element;
};

const viewToggle = ({ index }: Header, { rendered, hidden, switchMode }: Actions) => {
  const action = rendered ? 'Show source' : 'Show rendered';
  const icon = rendered ? icons.code : icons.rendered;

  const hidesEdits = rendered && hidden;

  const setting = commandKeys + ' sets the default';
  const detail = hidesEdits ? 'Some changes are only visible in source' : setting;

  return toggleElement({
    label: 'Rendered view',
    action,
    detail,
    icon,
    pressed: rendered,
    marked: hidesEdits,
    pick: () => {
      switchMode(index, !rendered);
    },
  });
};

const wholeToggle = (index: number, { shown, turnWhole }: Actions) => {
  const isWhole = shown === 'whole';
  const action = wholeActions[isWhole ? 'whole' : 'part'];
  const icon = isWhole ? icons.fold : icons.unfold;

  return toggleElement({
    label: 'Whole file',
    action,
    icon,
    pressed: isWhole,
    marked: false,
    pick: () => {
      turnWhole(index);
    },
  });
};

const whitespaceButton = (index: number, { whitespace, turnWhitespace }: Actions) => {
  const isShown = whitespace === 'shown';
  const action = isShown ? 'Hide' : 'Show';

  const button = buttonElement('small', 'Whitespace ' + whitespace, () => {
    turnWhitespace(index);
  });

  button.classList.add('fileWhitespace');
  // Finds the button again after a click, when the header is drawn anew.
  button.value = 'whitespace';
  setTip(button, action + ' whitespace changes in this file');

  return button;
};

export const moveNames = {
  review: (isWaiting: boolean): string => (isWaiting ? 'Remove from Review' : 'Add to Review'),
  putOff: 'Put off',
};

const moveButton = (value: 'review' | 'putOff', move: () => void) => {
  const button = buttonElement('toggle', '', move);

  button.classList.add('fileMove');
  button.value = value;

  return button;
};

const drawMove = (
  button: HTMLButtonElement,
  action: string,
  { icon, keys }: { readonly icon: string; readonly keys: readonly string[] },
) => {
  button.setAttribute('aria-label', action);
  setTip(button, action, undefined, keys);
  button.replaceChildren(iconElement(icon));
};

const showMoves = (element: HTMLElement, { waiting, last }: Pick<Actions, 'waiting' | 'last'>) => {
  const review = element.querySelector<HTMLButtonElement>('.fileMove[value="review"]');
  const off = element.querySelector<HTMLButtonElement>('.fileMove[value="putOff"]');

  if (review && off) {
    const icon = waiting ? icons.unreview : icons.review;

    drawMove(review, moveNames.review(waiting), { icon, keys: moveKeys.review });
    off.hidden = !waiting || last;
  }
};

/** Shows how far the reviewer is with the file, without a new header that would lose the focus. */
export const showViewed = (
  element: HTMLElement,
  {
    viewed,
    state,
    left,
    ...place
  }: Pick<Actions, 'viewed' | 'state' | 'left' | 'waiting' | 'last'>,
): void => {
  showMoves(element, place);

  const box = element.querySelector<HTMLInputElement>('.checkbox > input');
  const since = element.querySelector<HTMLElement>('.fileSince');

  const rest = element.querySelector<HTMLElement>('.fileLeft');

  if (rest) {
    rest.hidden = left === undefined || left === 0;
    rest.textContent = left === undefined ? '' : left + ' left';
    setTip(rest, plural(left ?? 0, 'changed line') + ' not viewed');
  }

  if (box && since) {
    box.checked = viewed;
    const { text, tip, detail } = states[state ?? 'viewed'];

    since.hidden = state === undefined;
    since.textContent = text;
    since.dataset.state = state;
    setTip(since, tip, detail);
    box.ariaDescription = state === undefined ? null : text;
  }
};

export const attachHeader = (block: Header, element: HTMLElement, actions: Actions): void => {
  element.className = 'fileExtent';
  const button = buttonElement('heading', '');

  button.classList.add('fileHeader');
  button.dataset.file = String(block.index);
  const counts = span('fileCounts');

  const lines = countLines(block.file);

  // The parts of the path are drawn apart, which a screen reader would hear as two words.
  const spoken = [block.file.path, block.file.label, ...lines.map(({ words }) => words)];

  button.setAttribute('aria-label', spoken.join(', '));

  const changes = lines.map(({ kind, text, words }) => {
    const count = document.createElement('span');

    count.dataset.kind = kind;
    count.textContent = text;
    setTip(count, words);

    return count;
  });

  counts.append(...changes);
  button.append(iconElement(icons.open), pathElement(block.file.path));

  if (block.file.note !== undefined) {
    button.append(noteElement(block.file.note));
  }

  button.append(counts);
  const bar = document.createElement('div');

  bar.className = 'fileBar';
  bar.style.height = pixels(rowHeights.fileHeader);
  setMenu(bar, 'file', block.index);
  // Before the controls, which must stay in place when it shows.
  bar.append(button, span('fileSince'));
  element.append(bar);

  if (actions.failed) {
    const warning = document.createElement('small');

    warning.className = 'fileWarning';
    warning.textContent = 'Preview unavailable';
    bar.append(warning);
  }

  const { index } = block;

  if (actions.whitespace) {
    bar.append(whitespaceButton(index, actions));
  }

  if (actions.shown) {
    bar.append(wholeToggle(index, actions));
  }

  if (block.file.markdown === true || block.file.image === true) {
    bar.append(viewToggle(block, actions));
  }

  const viewed = checkboxElement({
    label: 'Viewed',
    subject: block.file.path,
    checked: actions.viewed,
    pick: () => {
      actions.view(index);
    },
  });

  const off = moveButton('putOff', () => {
    actions.putOff(index);
  });

  const review = moveButton('review', () => {
    actions.turnReview(index);
  });

  drawMove(off, moveNames.putOff, { icon: icons.off, keys: moveKeys.putOff });
  bar.append(span('fileLeft'), off, review, viewed);
  showViewed(element, actions);
};

export const dockInput = (dock: HTMLElement, node: HTMLElement, signal: AbortSignal): void => {
  dock.addEventListener(
    'wheel',
    (event) => {
      if (event.ctrlKey || event.shiftKey || !event.deltaY) {
        return;
      }

      const units = [1, rowHeights.line, node.clientHeight];
      const unit = units[event.deltaMode] ?? 1;

      node.scrollBy(0, event.deltaY * unit);
      event.preventDefault();
    },
    { signal, passive: false },
  );

  dock.addEventListener(
    'keydown',
    (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) {
        return;
      }

      const offsets: Record<string, number> = {
        ArrowDown: 40,
        ArrowUp: -40,
        PageDown: node.clientHeight,
        PageUp: -node.clientHeight,
        Home: -node.scrollHeight,
        End: node.scrollHeight,
      };

      const offset = offsets[event.key];

      if (offset !== undefined) {
        event.preventDefault();
        node.scrollBy(0, offset);
      }
    },
    { signal },
  );
};
