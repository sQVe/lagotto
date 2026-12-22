import type { Html } from 'effect/ui/html';

const variants = {
  outline: 'buttonOutline',
  link: 'buttonLink',
  small: 'buttonSmall',
  choice: 'buttonChoice',
  row: 'buttonRow',
  heading: 'buttonHeading',
} as const;

export type ButtonVariant = keyof typeof variants;

export const button = <M>(
  h: Html.H<M>,
  variant: ButtonVariant,
  message: M,
): Html.Element<M, never, Html.Events, HTMLButtonElement, 'button'> =>
  h.button.class('button', variants[variant]).on('click', message);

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
