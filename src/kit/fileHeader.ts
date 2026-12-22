import { buttonElement } from './button.ts';
import { choiceElement } from './choice.ts';
import { pixels, rowHeights } from './rowHeights.ts';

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

  if (block.file.markdown === true) {
    const index = block.index;
    const rendered = actions.rendered;

    if (actions.failed) {
      const warning = document.createElement('small');

      warning.className = 'fileWarning';
      warning.textContent = 'Preview unavailable';
      bar.append(warning);
    }

    if (rendered && actions.expanded) {
      bar.append(
        buttonElement('small', 'Fold context', () => {
          actions.fold(index);
        }),
      );
    }

    const hidden = rendered && actions.hidden;

    bar.append(
      choiceElement('Markdown view', [
        {
          label: 'Source',
          selected: !rendered,
          action: () => {
            actions.switchMode(index, false);
          },
          ...(hidden ? { hint: 'Some changes are only visible in source' } : {}),
        },
        {
          label: 'Rendered',
          selected: rendered,
          action: () => {
            actions.switchMode(index, true);
          },
        },
      ]),
    );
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
