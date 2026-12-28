import { isSameStyle, lineHeight } from '../../../kit/style/codeStyle.ts';
import type { CodeStyle } from '../../../kit/style/codeStyle.ts';
import type { Drawing } from '../pages/pageRenderer/pageRenderer.ts';
import type { Layout } from './place.ts';

/** How the reader wants the code to look. */
export interface Choice extends CodeStyle {
  readonly layout: Layout | 'automatic';
  readonly wrap: boolean;
}

/** How the code looks now, and how it should look. */
export interface CodeLook {
  readonly drawing: Drawing;
  readonly layout: () => Layout;
  readonly rowHeight: () => number;
  readonly isAutomatic: () => boolean;
  /** Takes in another choice. Says whether it is one. */
  readonly choose: (next: Choice) => boolean;
  /** How to draw the code, when that is not how it is drawn now. */
  readonly next: () => Drawing | undefined;
  readonly use: (next: Drawing) => void;
}

const isSame = (a: Choice, b: Choice) =>
  a.layout === b.layout && a.wrap === b.wrap && isSameStyle(a, b);

/** Takes how many characters fit in each of two columns. */
export const codeLook = (
  initial: Choice,
  capacity: (style: CodeStyle) => { fits: boolean; room: number; measure: Drawing['measure'] },
): CodeLook => {
  let choice = initial;

  const wanted = (): Drawing => {
    const { layout, wrap, font, textSize, tabWidth } = choice;
    const style = { font, textSize, tabWidth };
    const { fits, room, measure } = capacity(style);
    const fitting = fits ? 'split' : 'unified';
    const drawn = layout === 'automatic' ? fitting : layout;
    const columns = wrap && drawn === 'split' ? room : Infinity;

    return { layout: drawn, columns, measure, wrap, ...style };
  };

  let drawing = wanted();

  return {
    get drawing(): Drawing {
      return drawing;
    },
    layout: () => drawing.layout,
    rowHeight: () => lineHeight(drawing.textSize),
    isAutomatic: () => choice.layout === 'automatic',
    choose(next): boolean {
      const isOther = !isSame(next, choice);

      choice = isOther ? next : choice;

      return isOther;
    },
    next(): Drawing | undefined {
      const next = wanted();

      return isSame(next, drawing) && next.columns === drawing.columns ? undefined : next;
    },
    use(next): void {
      drawing = next;
    },
  };
};
