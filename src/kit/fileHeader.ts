import { buttonElement } from './button.ts';
import { checkboxElement } from './checkbox.ts';
import { setMenu } from './contextMenu.ts';
import { wholeActions } from './gaps.ts';
import type { Shown } from './gaps.ts';
import { iconElement } from './iconElement.ts';
import { icons } from './icons.ts';
import { plural } from './plural.ts';
import { pixels, rowHeights } from './rowHeights.ts';
import { commandKeys } from './shortcut.ts';
import { toggleElement } from './toggle.ts';
import { setTip } from './Tooltip.ts';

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

interface Actions {
  rendered: boolean;
  failed: boolean;
  hidden: boolean;
  /** How much of the file is on screen, when the diff hides some of it. */
  shown: Shown | undefined;
  viewed: boolean;
  /** Whether the file changed after it was viewed. */
  changed: boolean;
  /** How many changed lines are left, when some are viewed. */
  left: number | undefined;
  /** What happens to whitespace changes, when the file has any that can hide. */
  whitespace: 'hidden' | 'shown' | undefined;
  view: (index: number) => void;
  turnWhitespace: (index: number) => void;
  turnWhole: (index: number) => void;
  switchMode: (index: number, rich: boolean) => void;
}

/** How many lines a file gained and lost. A side without any is left out. */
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

const viewToggle = ({ index, file }: Header, { rendered, hidden, switchMode }: Actions) => {
  const action = rendered ? 'Show source' : 'Show rendered';
  const icon = rendered ? icons.eye : icons.code;

  const hidesEdits = rendered && hidden;

  const setting = file.image === true ? undefined : commandKeys + ' sets the default for Markdown';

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
  button.setAttribute('aria-pressed', String(isShown));
  setTip(button, action + ' whitespace changes in this file');

  return button;
};

/** Shows whether the reviewer has viewed the file, without a new header that would lose the focus. */
export const showViewed = (
  element: HTMLElement,
  { viewed, changed, left }: Pick<Actions, 'viewed' | 'changed' | 'left'>,
): void => {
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
    since.hidden = !changed;
    box.ariaDescription = changed ? since.textContent : null;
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
  bar.append(button);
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

  const since = span('fileSince', 'Changed since viewed');

  setTip(since, 'Changed since viewed');
  bar.append(since, span('fileLeft'), viewed);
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
