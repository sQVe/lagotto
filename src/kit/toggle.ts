import { buttonElement } from './button.ts';
import { iconElement } from './iconElement.ts';
import { setTip } from './Tooltip.ts';

interface Toggle {
  /** Names what is on while the button is pressed. */
  readonly label: string;
  /** Says what a click does. */
  readonly action: string;
  /** Says one more thing about the button. */
  readonly detail?: string | undefined;
  readonly icon: string;
  readonly pressed: boolean;
  /** Puts a dot on the button, which `detail` explains. */
  readonly marked: boolean;
  readonly pick: () => void;
}

/** An icon button that turns one thing on or off. */
export const toggleElement = (toggle: Toggle): HTMLButtonElement => {
  const element = buttonElement('toggle', '', toggle.pick);

  element.append(iconElement(toggle.icon));
  element.value = toggle.label;
  element.setAttribute('aria-label', toggle.label);
  element.setAttribute('aria-pressed', String(toggle.pressed));
  setTip(element, toggle.action, toggle.detail);

  if (toggle.detail !== undefined) {
    element.setAttribute('aria-description', toggle.detail);
  }

  if (toggle.marked) {
    element.dataset.hint = '';
  }

  return element;
};
