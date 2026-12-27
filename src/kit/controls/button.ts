import type { Html } from 'effect/ui/html';

const variants = {
  main: 'buttonMain',
  icon: 'buttonIcon',
  clear: 'buttonIcon buttonClear',
  link: 'buttonLink',
  small: 'buttonSmall',
  heading: 'buttonHeading',
  row: 'buttonRow',
} as const;

export type ButtonVariant = keyof typeof variants;

/** A button without a click of its own, for a control that handles it. */
export const plainButton = <M>(
  h: Html.H<M>,
  variant: ButtonVariant,
): Html.Element<M, never, Html.Events, HTMLButtonElement, 'button'> =>
  h.button.class('button', variants[variant]);

export const button = <M>(
  h: Html.H<M>,
  variant: ButtonVariant,
  message: M,
): Html.Element<M, never, Html.Events, HTMLButtonElement, 'button'> =>
  plainButton(h, variant).on('click', message);

export const buttonElement = (
  variant: ButtonVariant,
  label: string,
  action?: () => void,
): HTMLButtonElement => {
  const element = document.createElement('button');

  element.type = 'button';
  element.className = 'button ' + variants[variant];
  element.textContent = label;

  if (action) {
    element.addEventListener('click', action);
  }

  return element;
};
