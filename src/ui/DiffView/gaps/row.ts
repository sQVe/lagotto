import { buttonElement } from '../../../kit/controls/button.ts';
import { iconElement } from '../../../kit/icons/iconElement.ts';
import { icons } from '../../../kit/icons/icons.ts';
import { setMenu } from '../../../kit/overlays/contextMenu.ts';
import { setTip } from '../../../kit/overlays/Tooltip.ts';
import { plural } from '../../../kit/plural.ts';
import { gapStep } from './gaps.ts';
import type { Edge, From, Heading } from './gaps.ts';

interface GapRow {
  readonly edge?: Edge | undefined;
  /** The first hidden line, in the new version. */
  readonly next: number;
  readonly lines: number;
  /** Whether the file has code above and below the hidden lines. */
  readonly above: boolean;
  readonly below: boolean;
  /** Whether an arrow opens whole paragraphs, which can have more lines than a step. */
  readonly inBlocks?: boolean;
  /** The part of the file that the code below starts in. */
  readonly heading?: Heading | undefined;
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

const mainButton = (
  element: HTMLElement,
  { lines, inBlocks = false, edge }: GapRow,
  open: (from: From, size?: number) => void,
) => {
  const all = buttonElement('small', 'Show ' + plural(lines, 'line'), () => {
    if (edge) {
      open(edge.from, edge.lines);
    } else {
      open('all');
    }
  });

  if (!inBlocks) {
    setMenu(element, 'gap', lines, () => {
      open('all');
    });
  }

  if (edge) {
    const name = document.createElement('code');
    const direction = edge.from === 'below' ? 'start' : 'end';
    const count = edge.lines.toLocaleString('en-US') + (edge.lines === 1 ? ' line' : ' lines');

    name.textContent = edge.name;
    all.replaceChildren('Show to ' + direction + ' of ', name, ' (' + count + ')');
    setTip(name, edge.name, edge.comment);

    if (edge.sentence !== undefined) {
      const sentence = document.createElement('span');

      sentence.className = 'gapSentence';
      sentence.textContent = edge.sentence;
      setTip(sentence, edge.comment ?? edge.sentence);
      all.append(sentence);
    }
  }

  return all;
};

/** Fills a row that stands for hidden lines. It keeps the focus on the button that had it. */
export const drawGap = (
  element: HTMLElement,
  row: GapRow,
  open: (from: From, size?: number) => void,
): void => {
  const { next, lines, above, below, heading, inBlocks = false } = row;
  const focused = element.querySelector<HTMLButtonElement>('button:focus')?.value;
  const arrows = document.createElement('span');
  const isLong = lines > gapStep;
  const some = inBlocks ? 'more' : gapStep + ' lines';

  arrows.className = 'gapArrows';

  if (isLong && above) {
    arrows.append(arrow('above', `Show ${some} after line ${next - 1}`, open));
  }

  if (isLong && below) {
    arrows.append(arrow('below', `Show ${some} before line ${next + lines}`, open));
  }

  const all = mainButton(element, row, open);

  all.value = 'all';
  element.replaceChildren(arrows, all);

  if (heading !== undefined) {
    const name = document.createElement('code');

    name.textContent = heading.text;
    setTip(name, heading.text, heading.comment);
    element.append(name);
  }

  if (focused !== undefined) {
    const same = element.querySelector<HTMLButtonElement>(`button[value='${focused}']`);

    (same ?? all).focus({ preventScroll: true });
  }
};
