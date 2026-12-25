import { codeStyle } from '../../../kit/style/codeStyle.ts';
import type { CodeStyle } from '../../../kit/style/codeStyle.ts';

export interface ColumnRuler {
  readonly card: HTMLElement;
  readonly columns: HTMLElement;
  readonly fits: (style: CodeStyle) => boolean;
}

/** Gives an element the look of code. */
export const dress = (element: HTMLElement, style: CodeStyle): void => {
  for (const [name, value] of Object.entries(codeStyle(style))) {
    element.style.setProperty(name, value);
  }
};

/** An unseen card that measures whether each of two columns fits 80 characters. */
export const columnRuler = (): ColumnRuler => {
  const card = document.createElement('div');
  const columns = document.createElement('div');

  card.className = 'columnRuler';
  card.append(columns);

  return {
    card,
    columns,
    fits: (style: CodeStyle) => {
      // The card has a style of its own, so that asking does not move the code on screen.
      dress(card, style);

      return columns.getBoundingClientRect().width <= card.clientWidth;
    },
  };
};
