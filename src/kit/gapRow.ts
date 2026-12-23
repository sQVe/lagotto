import { buttonElement } from './button.ts';
import { gapStep } from './gaps.ts';
import type { From } from './gaps.ts';
import { iconElement } from './iconElement.ts';
import { icons } from './icons.ts';
import { plural } from './plural.ts';
import { setTip } from './Tooltip.ts';

interface GapRow {
  /** The first hidden line, in the new version. */
  readonly next: number;
  readonly lines: number;
  /** Whether the file has code above and below the hidden lines. */
  readonly above: boolean;
  readonly below: boolean;
  /** The part of the file that the code below starts in. */
  readonly heading?: string | undefined;
}

const arrow = (from: From, action: string, open: (from: From) => void) => {
  const button = buttonElement('small', '', () => {
    open(from);
  });

  const icon = from === 'above' ? icons.down : icons.up;

  button.append(iconElement(icon));
  button.value = from;
  button.ariaLabel = action;
  setTip(button, action);

  return button;
};

/** Fills a row that stands for hidden lines. It keeps the focus on the button that had it. */
export const drawGap = (
  element: HTMLElement,
  { next, lines, above, below, heading }: GapRow,
  open: (from: From) => void,
): void => {
  const focused = element.querySelector<HTMLButtonElement>('button:focus')?.value;
  const arrows = document.createElement('span');
  const isLong = lines > gapStep;

  arrows.className = 'gapArrows';

  if (isLong && above) {
    arrows.append(arrow('above', `Show ${gapStep} lines after line ${next - 1}`, open));
  }

  if (isLong && below) {
    arrows.append(arrow('below', `Show ${gapStep} lines before line ${next + lines}`, open));
  }

  const all = buttonElement('small', 'Show ' + plural(lines, 'line'), () => {
    open('all');
  });

  all.value = 'all';
  element.replaceChildren(arrows, all);

  if (heading !== undefined) {
    const name = document.createElement('code');

    name.textContent = heading;
    setTip(name, heading);
    element.append(name);
  }

  if (focused !== undefined) {
    const same = element.querySelector<HTMLButtonElement>(`button[value='${focused}']`);

    (same ?? all).focus({ preventScroll: true });
  }
};
