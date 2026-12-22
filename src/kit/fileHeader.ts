import { control } from './prose.ts';
import { headerHeight } from './reviewLayout.ts';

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

      option.value = mode;
      option.setAttribute('aria-pressed', String(rendered === rich));

      if (!rich && rendered && actions.hidden) {
        option.className = 'sourceHint';
        option.title = 'Some changes are only visible in source';
        option.setAttribute('aria-description', option.title);
      }

      bar.append(option);
    }
  }
};
