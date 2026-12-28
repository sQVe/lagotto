import { codeStyle } from '../../../kit/style/codeStyle.ts';
import type { CodeStyle } from '../../../kit/style/codeStyle.ts';

export interface ColumnRuler {
  readonly card: HTMLElement;
  readonly columns: HTMLElement;
  readonly capacity: (style: CodeStyle) => {
    readonly fits: boolean;
    readonly room: number;
    readonly measure: (text: string) => number;
  };
}

// The two columns of the ruler include both gutters and their dividers.
const rulerCharacters = 178;
const dividerPixels = 5;
const minimumColumns = 80;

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
    capacity: (style: CodeStyle) => {
      // The card has a style of its own, so that asking does not move the code on screen.
      dress(card, style);

      const full = columns.getBoundingClientRect().width;
      const character = (full - dividerPixels) / rulerCharacters;

      if (character <= 0) {
        return { fits: false, room: 0, measure: () => Infinity };
      }

      const extra = Math.floor((card.clientWidth - full) / (2 * character));
      const room = Math.max(0, minimumColumns + extra);
      const canvas = document.createElement('canvas').getContext('2d');

      if (canvas) {
        const { fontSize, fontFamily } = getComputedStyle(card);

        canvas.font = fontSize + ' ' + fontFamily;
      }

      const measure = (text: string) => {
        const spaces = ' '.repeat(style.tabWidth);
        const line = text.replace(/\r?\n$/u, '').replaceAll('\t', spaces);

        return canvas ? canvas.measureText(line).width / character : Infinity;
      };

      return { fits: full <= card.clientWidth, room, measure };
    },
  };
};
