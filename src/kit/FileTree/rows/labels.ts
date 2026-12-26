import type { Action } from '../model.ts';

const setAttribute = (element: Element, name: string, value: string) => {
  // Setting it again would call the observer again.
  if (element.getAttribute(name) !== value) {
    element.setAttribute(name, value);
  }
};

const describeIcon = (icon: SVGElement, said: Action['heading']) => {
  if (said) {
    icon.dataset['tip'] = said.name;
    icon.dataset['tipDetail'] = said.detail;
    icon.setAttribute('role', 'button');
    icon.setAttribute('tabindex', '0');
    icon.setAttribute('aria-label', said.name);
    icon.setAttribute('aria-description', said.detail);
    icon.setAttribute('aria-hidden', 'false');
  } else {
    delete icon.dataset['tip'];
    delete icon.dataset['tipDetail'];

    icon.setAttribute('aria-hidden', 'true');

    for (const name of ['role', 'tabindex', 'aria-label', 'aria-description']) {
      icon.removeAttribute(name);
    }
  }
};

/**
 * The tree hides a decoration made of parts from screen readers, because the name of the row has its
 * text. That would hide the button too. The tree reuses the element and does not hide it again.
 */
const describeDecoration = (row: HTMLElement, holdsButton: boolean) => {
  const drawn = row.querySelector<HTMLElement>('[data-item-section="decoration"] > span');

  if (holdsButton || drawn?.firstElementChild == null) {
    drawn?.removeAttribute('aria-hidden');
  } else {
    drawn.setAttribute('aria-hidden', 'true');
  }
};

const describeSelected = (row: HTMLElement) => {
  const { selected, itemSelected } = row.dataset;
  const isCurrent = itemSelected === 'true';

  setAttribute(row, 'aria-selected', String(isCurrent || selected !== undefined));
  setAttribute(row, 'aria-current', String(isCurrent));
};

/** Writing the same text again would call the observer again. */
const saysSame = ({ dataset }: SVGElement, said: Action['heading']) =>
  dataset['tip'] === said?.name && dataset['tipDetail'] === said?.detail;

// The tree passes on no ARIA attributes for a row, so say what changed once it has drawn the row.
export const describe = (root: ShadowRoot, actions: readonly Action[]): void => {
  const headings = new Map(actions.map(({ section, heading }) => [section, heading]));
  const tree = root.querySelector('[role="tree"]');

  if (tree) {
    setAttribute(tree, 'aria-multiselectable', 'true');
  }

  for (const row of root.querySelectorAll<HTMLElement>('[data-item-path]')) {
    const { beside, tipDetail } = row.dataset;
    const said = [beside, tipDetail].filter((part) => part !== undefined).join(' · ');

    // Rows that stick to the top have no role.
    if (row.role === 'treeitem') {
      describeSelected(row);
    }

    if (said === '') {
      row.removeAttribute('aria-description');
    } else {
      row.setAttribute('aria-description', said);
    }

    // The tree reuses its elements, so the icon can have been on another row.
    const icon = row.querySelector<SVGElement>('[data-item-section="decoration"] svg');

    const button = headings.get(row.dataset['button'] ?? '');

    describeDecoration(row, button !== undefined);

    if (icon && !saysSame(icon, button)) {
      describeIcon(icon, button);
    }
  }
};
