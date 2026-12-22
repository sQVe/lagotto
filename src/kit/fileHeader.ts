import { buttonElement } from './button.ts';
import { setMenu } from './contextMenu.ts';
import { icons } from './icons.ts';
import { plural } from './plural.ts';
import { pixels, rowHeights } from './rowHeights.ts';
import { commandKeys } from './shortcut.ts';
import { toggleElement } from './toggle.ts';
import { setTip } from './Tooltip.ts';

interface Header {
  index: number;
  file: {
    label: string;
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
  expanded: boolean;
  fold: (index: number) => void;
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

export const attachHeader = (block: Header, element: HTMLElement, actions: Actions): void => {
  element.className = 'fileExtent';
  const button = buttonElement('heading', '');

  button.classList.add('fileHeader');
  button.dataset.file = String(block.index);
  const path = document.createElement('span');
  const status = document.createElement('span');

  path.className = 'filePath';
  status.className = 'fileLabel';
  status.textContent = block.file.label;
  setTip(status, block.file.label);

  const counts = document.createElement('span');

  counts.className = 'fileCounts';

  const changes = countLines(block.file).map(({ kind, text, words }) => {
    const count = document.createElement('span');

    count.dataset.kind = kind;
    count.textContent = text;
    setTip(count, words);

    return count;
  });

  counts.append(...changes);
  button.append(path, status, counts);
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

  if (block.file.markdown === true || block.file.image === true) {
    const index = block.index;
    const rendered = actions.rendered;

    if (rendered && actions.expanded) {
      bar.append(
        buttonElement('small', 'Fold context', () => {
          actions.fold(index);
        }),
      );
    }

    bar.append(viewToggle(block, actions));
  }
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
