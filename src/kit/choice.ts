import type { Html } from 'effect/ui/html';

import { button, buttonElement } from './button.ts';

interface Option {
  readonly label: string;
  readonly selected: boolean;
}

interface MessageOption<M> extends Option {
  readonly message: M;
}

interface ActionOption extends Option {
  readonly action: () => void;
  readonly hint?: string;
}

export const choice = <M>(
  h: Html.H<M>,
  labelledBy: string,
  options: readonly MessageOption<M>[],
): Html.Element<M, never, Html.Events, HTMLDivElement, 'div'> =>
  h.div
    .class('choice')
    .attr('role', 'group')
    .attr('aria-labelledby', labelledBy)
    .children(
      options.map(({ label, selected, message }) => {
        const pressed = selected ? 'true' : 'false';

        return button(h, 'choice', message).attr('aria-pressed', pressed).children(label);
      }),
    );

export const choiceElement = (label: string, options: readonly ActionOption[]): HTMLElement => {
  const group = document.createElement('div');

  group.className = 'choice choiceSmall';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);

  for (const option of options) {
    const element = buttonElement('choice', option.label, option.action);

    element.value = option.label;
    element.setAttribute('aria-pressed', String(option.selected));

    if (option.hint !== undefined) {
      element.classList.add('choiceHint');
      element.title = option.hint;
      element.setAttribute('aria-description', option.hint);
    }

    group.append(element);
  }

  return group;
};
