import { buttonElement } from '../../../kit/controls/button.ts';
import { iconElement } from '../../../kit/icons/iconElement.ts';
import { icons } from '../../../kit/icons/icons.ts';
import { oneLine } from '../../../kit/oneLine.ts';
import { setMenu } from '../../../kit/overlays/contextMenu.ts';
import { setTip } from '../../../kit/overlays/Tooltip.ts';
import { plural } from '../../../kit/plural.ts';
import { sinceWords } from '../../../kit/sinceWords.ts';
import { pixels, rowHeights } from '../../../kit/style/rowHeights.ts';
import type { FileEntry } from '../layout/reviewLayout.ts';

interface Header {
  index: number;
  file: {
    path: string;
    /** What to show instead of the path. */
    shownPath?: string;
    label: string;
    note?: string;
    additions: number;
    deletions: number;
    unchanged?: boolean;
    inWhole?: FileEntry['inWhole'];
  };
}

export type FileState = 'outdated' | 'settled' | 'updated' | keyof typeof sinceWords;

interface Actions {
  failed: boolean;
  /** Whether the preview leaves out some changes, which only the source shows. */
  hidden: boolean;
  viewed: boolean;
  /** What to say about the version of the file. */
  state: FileState | undefined;
  /** How many changed lines are left, when some are viewed. */
  left: number | undefined;
  /** What happens to whitespace changes, when the file has any that can hide. */
  whitespace: 'hidden' | 'shown' | undefined;
  hidesWhitespace: boolean;
  turnWhitespace: (index: number) => void;
  showSource: (index: number) => void;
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

/** Compares a file with what the whole branch shows of it. */
export const describeWhole = (
  inWhole: FileEntry['inWhole'],
  hidesWhitespace: boolean,
): { text: string; words: string } | undefined => {
  if (inWhole === undefined) {
    return undefined;
  }

  if (typeof inWhole === 'string') {
    const text = inWhole === 'same' ? 'Same as in the whole branch' : 'Not in the whole branch';

    return { text, words: text };
  }

  const quiet = hidesWhitespace ? inWhole.quiet : undefined;
  const counts = countLines(quiet ?? inWhole);

  const text = inWhole.isEdited ? [] : ['No new edits'];
  const words = [...text];

  // A picture has no lines to count either, but nothing hides there.
  if (counts.length > 0) {
    const shown = counts.map((count) => count.text).join(' ');
    const spoken = counts.map((count) => count.words).join(', ');

    text.push('Whole branch ' + shown);
    words.push('Whole branch: ' + spoken);
  } else if (quiet) {
    text.push('Whole branch only whitespace');
    words.push('Whole branch: only whitespace');
  }

  return text.length === 0 ? undefined : { text: text.join(' · '), words: words.join('. ') };
};

export const splitPath = (path: string): { folder: string; name: string } => {
  const line = oneLine(path);
  const start = line.lastIndexOf('/') + 1;

  return { folder: line.slice(0, start), name: line.slice(start) };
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

const whitespaceButton = (index: number, { whitespace, turnWhitespace }: Actions) => {
  const hidden = whitespace === 'hidden';
  const icon = hidden ? icons.spaceOff : icons.space;
  const name = (hidden ? 'Show' : 'Hide') + ' whitespace changes in this file';

  const button = buttonElement('icon', '', () => {
    turnWhitespace(index);
  });

  button.classList.add('fileWhitespace');
  // Finds the button again after a click, when the header is drawn anew.
  button.value = 'whitespace';
  button.setAttribute('aria-label', name);
  setTip(button, name);
  button.append(iconElement(icon));

  return button;
};

const sourceButton = (index: number, { showSource }: Actions) => {
  const button = buttonElement('small', 'Some changes hidden', () => {
    showSource(index);
  });

  button.classList.add('fileHiding');
  button.value = 'source';
  setTip(button, 'Show the source, which has every change');

  return button;
};

/** Shows how far the reviewer is with the file, without a new header that would lose the focus. */
export const showViewed = (
  element: HTMLElement,
  { viewed, state, left = 0 }: Pick<Actions, 'viewed' | 'state' | 'left'>,
): void => {
  const button = element.querySelector<HTMLElement>('.fileHeader');
  const since = element.querySelector<HTMLElement>('.fileSince');
  const rest = element.querySelector<HTMLElement>('.fileLeft');

  if (!button || !since || !rest) {
    throw new Error('The header of a file lacks its parts');
  }

  const { text, tip, detail } = states[state ?? 'viewed'];
  const some = left > 0 ? left + ' left' : '';
  const about = viewed ? 'Viewed' : plural(left, 'changed line') + ' not viewed';

  since.hidden = state === undefined;
  since.textContent = text;
  since.dataset.state = state;
  setTip(since, tip, detail);

  rest.textContent = viewed ? 'Viewed' : some;
  rest.hidden = rest.textContent === '';
  setTip(rest, about);

  const spoken = [since, rest].filter((part) => !part.matches('[hidden]'));
  const words = spoken.map((part) => part.textContent);

  button.ariaDescription = words.length > 0 ? words.join(', ') : null;
};

export const attachHeader = (block: Header, element: HTMLElement, actions: Actions): void => {
  element.className = 'fileExtent';
  const button = buttonElement('heading', '');

  button.classList.add('fileHeader');
  button.dataset.file = String(block.index);
  const counts = span('fileCounts');

  const { path, shownPath = path } = block.file;
  const lines = countLines(block.file);

  // The parts of the path are drawn apart, which a screen reader would hear as two words.
  const whole = describeWhole(block.file.inWhole, actions.hidesWhitespace);
  const changed = lines.map(({ words }) => words);
  const spoken = [shownPath, block.file.label, ...changed, ...(whole ? [whole.words] : [])];

  button.setAttribute('aria-label', spoken.join(', '));

  const changes = lines.map(({ kind, text, words }) => {
    const count = document.createElement('span');

    count.dataset.kind = kind;
    count.textContent = text;
    setTip(count, words);

    return count;
  });

  counts.append(...changes);
  button.append(iconElement(icons.open), pathElement(shownPath));

  if (block.file.note !== undefined) {
    button.append(noteElement(block.file.note));
  }

  button.append(counts);

  if (whole) {
    const compared = span('fileWhole', whole.text);

    setTip(compared, whole.words);
    button.append(compared);
  }

  const bar = document.createElement('div');

  bar.className = 'fileBar';
  bar.style.height = pixels(rowHeights.fileHeader);

  if (block.file.unchanged !== true) {
    setMenu(bar, 'file', block.index);
  }

  // Before the controls, which must stay in place when it shows.
  bar.append(button, span('fileSince'));
  element.append(bar);

  if (actions.failed) {
    const warning = document.createElement('small');

    warning.className = 'fileWarning';
    warning.textContent = 'Preview unavailable';
    setTip(warning, warning.textContent);
    bar.append(warning);
  }

  const { index } = block;

  if (actions.hidden) {
    bar.append(sourceButton(index, actions));
  }

  bar.append(span('fileLeft'));

  // Last, so that it stays under the pointer when a click changes the text before it.
  if (actions.whitespace) {
    bar.append(whitespaceButton(index, actions));
  }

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
