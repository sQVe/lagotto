import type { Side } from '../layout/place.ts';
import { sideOf } from '../selection/codeRange.ts';

/** A drawn name: its line, and the characters there that it takes. */
export interface DrawnName {
  readonly row: HTMLElement;
  readonly start: number;
  readonly end: number;
}

const names = /[\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*/gu;

/** The first name that has one of the characters between two places. */
export const nameIn = (
  text: string,
  from: number,
  to: number,
): readonly [start: number, end: number] | undefined => {
  for (const { 0: name, index } of text.matchAll(names)) {
    const end = index + name.length;

    if (end > from) {
      return index < to ? [index, end] : undefined;
    }
  }

  return undefined;
};

const lineAt = (x: number, y: number) => {
  const root = document.elementFromPoint(x, y)?.shadowRoot;
  const row = root?.elementFromPoint(x, y)?.closest('[data-line]');

  return root && row instanceof HTMLElement ? { root, row } : undefined;
};

/** The name under the pointer. */
export const nameAt = ({
  clientX: x,
  clientY: y,
}: Pick<MouseEvent, 'clientX' | 'clientY'>): DrawnName | undefined => {
  const found = lineAt(x, y);

  if (!found) {
    return undefined;
  }

  const { root, row } = found;
  const caret = document.caretPositionFromPoint(x, y, { shadowRoots: [root] });
  const box = caret?.getClientRect();

  if (!caret || !box || !row.contains(caret.offsetNode)) {
    return undefined;
  }

  const range = document.createRange();

  range.selectNodeContents(row);
  range.setEnd(caret.offsetNode, caret.offset);

  // The caret goes to the nearest gap, which can be after the character.
  const isAfter = x < box.left || y < box.top;
  const character = range.toString().length - Number(isAfter);
  const name = nameIn(row.textContent, character, character + 1);

  return name && { row, start: name[0], end: name[1] };
};

/** The first name in some text of a line. */
export const nameOf = (text: Range): DrawnName | undefined => {
  const row = text.startContainer.parentElement?.closest<HTMLElement>('[data-line]');

  if (!row) {
    return undefined;
  }

  const lead = document.createRange();

  lead.selectNodeContents(row);
  lead.setEnd(text.startContainer, text.startOffset);

  const from = lead.toString().length;
  const name = nameIn(row.textContent, from, from + text.toString().length);

  return name && { row, start: name[0], end: name[1] };
};

/** The numbers of a drawn line in the versions that have it. */
export const numbersOf = (row: HTMLElement): Readonly<Partial<Record<Side, number>>> => {
  const { line, altLine } = row.dataset;
  const own = sideOf(row);
  const other = own === 'left' ? 'right' : 'left';

  return {
    [own]: Number(line),
    ...(altLine === undefined ? {} : { [other]: Number(altLine) }),
  };
};
