import { iconElement } from '../icons/iconElement.ts';
import type { DropList } from './dropBars.ts';

/** The row in hand, and what it says that letting go does. */
interface Ghost {
  readonly ghost: HTMLElement;
  readonly goal: HTMLElement;
}

const goalIcon = '12';

export const makeGhost = (row: HTMLElement, count: number): Ghost => {
  const ghost = document.createElement('div');
  const copy = document.importNode(row, true);
  const place = row.getBoundingClientRect();
  const goal = document.createElement('span');

  for (const name of ['id', 'role', 'data-item-path', 'data-tip', 'data-menu', 'data-pointed']) {
    copy.removeAttribute(name);
  }

  copy.removeAttribute('data-item-selected');
  copy.style.translate = 'none';

  ghost.dataset['ghost'] = '';
  ghost.setAttribute('aria-hidden', 'true');
  ghost.inert = true;
  ghost.style.left = place.left + row.clientLeft + 'px';
  ghost.style.width = row.clientWidth + 'px';
  goal.dataset['goal'] = '';
  ghost.append(copy);

  if (count > 1) {
    const badge = document.createElement('span');

    badge.dataset['count'] = '';
    badge.textContent = String(count);
    ghost.append(badge);
  }

  ghost.append(goal);

  return { ghost, goal };
};

/** Says on the row in hand what letting go does, unless it stays in its list. */
export const describeGoal = ({ ghost, goal: badge }: Ghost, goal: DropList | undefined): void => {
  ghost.toggleAttribute('data-leaving', goal !== undefined);

  if (goal && badge.textContent !== goal.label) {
    const icon = iconElement(goal.icon);

    icon.setAttribute('width', goalIcon);
    icon.setAttribute('height', goalIcon);
    const label = document.createElement('span');

    label.textContent = goal.label;
    badge.replaceChildren(icon, label);
  }
};
