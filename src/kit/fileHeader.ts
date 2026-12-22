import { buttonElement } from './button.ts';
import { pixels, rowHeights } from './rowHeights.ts';
import { commandKeys } from './shortcut.ts';
import { toggleElement } from './toggle.ts';

interface Header {
  index: number;
  file: { label: string; markdown?: boolean };
}

interface Actions {
  rendered: boolean;
  failed: boolean;
  hidden: boolean;
  expanded: boolean;
  fold: (index: number) => void;
  switchMode: (index: number, rich: boolean) => void;
}

const code = 'M5.5 4.5L2 8L5.5 11.5M10.5 4.5L14 8L10.5 11.5';

const eye =
  'M1.5 8C3 5 5.3 3.5 8 3.5S13 5 14.5 8C13 11 10.7 12.5 8 12.5S3 11 1.5 8ZM10 8A2 2 0 1 1 6 8A2 2 0 1 1 10 8Z';

const viewToggle = ({ index }: Header, { rendered, hidden, switchMode }: Actions) => {
  const action = rendered ? 'Show source' : 'Show rendered';
  const setting = '. ' + commandKeys + ' sets the default for Markdown';
  const title = action + setting;
  const icon = rendered ? eye : code;

  const hint = rendered && hidden ? 'Some changes are only visible in source' : undefined;

  return toggleElement({
    label: 'Rendered view',
    title,
    icon,
    pressed: rendered,
    hint,
    action: () => {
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
  status.title = block.file.label;
  button.append(path, status);
  const bar = document.createElement('div');

  bar.className = 'fileBar';
  bar.style.height = pixels(rowHeights.fileHeader);
  bar.append(button);
  element.append(bar);

  if (actions.failed) {
    const warning = document.createElement('small');

    warning.className = 'fileWarning';
    warning.textContent = 'Preview unavailable';
    bar.append(warning);
  }

  if (block.file.markdown === true) {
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
