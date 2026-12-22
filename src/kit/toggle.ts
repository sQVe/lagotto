import { buttonElement } from './button.ts';

interface Toggle {
  /** Names what is on while the button is pressed. */
  readonly label: string;
  /** Says what a click does. */
  readonly title: string;
  readonly icon: string;
  readonly pressed: boolean;
  /** Marks the button with a dot and explains why. */
  readonly hint?: string | undefined;
  readonly action: () => void;
}

const svg = 'http://www.w3.org/2000/svg';

/** An icon button that turns one thing on or off. */
export const toggleElement = (toggle: Toggle): HTMLButtonElement => {
  const element = buttonElement('toggle', '', toggle.action);
  const icon = document.createElementNS(svg, 'svg');
  const path = document.createElementNS(svg, 'path');

  icon.setAttribute('viewBox', '0 0 16 16');
  icon.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', toggle.icon);
  icon.append(path);
  element.append(icon);
  element.value = toggle.label;
  element.title = toggle.title;
  element.setAttribute('aria-label', toggle.label);
  element.setAttribute('aria-pressed', String(toggle.pressed));

  if (toggle.hint !== undefined) {
    element.dataset.hint = '';
    element.title = toggle.title + '. ' + toggle.hint;
    element.setAttribute('aria-description', toggle.hint);
  }

  return element;
};
