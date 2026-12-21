import { control } from './prose.ts';
import { headerHeight } from './reviewLayout.ts';

interface Header {
  index: number;
  file: { label: string; markdown?: boolean };
}

interface Actions {
  rendered: boolean;
  failed: boolean;
  expanded: boolean;
  fold: (index: number) => void;
  switchMode: (index: number, rich: boolean) => void;
}

const preference = 'lagotto.markdown.v1';

export const preferred = (): boolean => {
  try {
    return localStorage.getItem(preference) !== 'source';
  } catch {
    return true;
  }
};

export const attachHeader = (block: Header, element: HTMLElement, actions: Actions): void => {
  element.className = 'fileExtent';
  const button = document.createElement('button');

  button.className = 'fileHeader';
  button.style.height = headerHeight + 'px';
  button.dataset.file = String(block.index);
  const path = document.createElement('span');
  const status = document.createElement('span');

  status.textContent = block.file.label;
  status.title = block.file.label;
  button.append(path, status);
  const bar = document.createElement('div');

  bar.className = 'fileBar';
  bar.style.height = headerHeight + 'px';
  bar.append(button);
  element.append(bar);

  if (block.file.markdown === true) {
    const index = block.index;
    const rendered = actions.rendered;

    if (actions.failed) {
      const warning = document.createElement('small');

      warning.textContent = 'Preview unavailable';
      bar.append(warning);
    }

    if (rendered && actions.expanded) {
      bar.append(
        control('Fold context', () => {
          actions.fold(index);
        }),
      );
    }

    for (const mode of ['Source', 'Rendered']) {
      const rich = mode === 'Rendered';

      const option = control(mode, () => {
        actions.switchMode(index, rich);
      });

      option.setAttribute('aria-pressed', String(rendered === rich));
      bar.append(option);
    }

    const save = control('☆', () => {
      try {
        const mode = rendered ? 'rendered' : 'source';

        localStorage.setItem(preference, mode);

        for (const star of element.parentElement?.querySelectorAll<HTMLButtonElement>(
          '[data-default]',
        ) ?? []) {
          star.textContent = star.dataset.default === mode ? '★' : '☆';
        }
      } catch {
        save.title = 'Cannot save default';
      }
    });

    save.dataset.default = rendered ? 'rendered' : 'source';
    save.title = 'Use this view by default for Markdown';
    save.setAttribute('aria-label', save.title);

    if (preferred() === rendered) {
      save.textContent = '★';
    }

    bar.append(save);
  }
};
