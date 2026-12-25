interface Mark {
  readonly beside: string | undefined;
  readonly below: string | undefined;
  readonly isAbout: boolean;
}

/** Draws a part of a joining line in an element, or takes it away. */
export const showTie = (part: HTMLElement | null, tie: string | undefined): void => {
  if (tie === undefined) {
    part?.removeAttribute('data-tie');
  } else if (part) {
    part.dataset.tie = tie;
  }
};

/** Puts comments under the text of a row. */
export const showNotes = (row: HTMLElement, boxes: readonly HTMLElement[]): void => {
  const drawn = row.querySelector('.rowNotes');
  const isSame = boxes.every((box, at) => drawn?.children[at] === box);

  // Putting the same ones there again would take the focus out of them.
  if (isSame && (drawn?.children.length ?? 0) === boxes.length) {
    return;
  }

  if (boxes.length === 0) {
    drawn?.remove();

    return;
  }

  const notes = drawn ?? document.createElement('div');

  notes.className = 'rowNotes';
  notes.replaceChildren(...boxes);
  row.append(notes);
};

/** Draws the joining line beside a row, and lights the row up for the comment in use. */
export const showRowMark = (row: HTMLElement, mark: Mark | undefined): void => {
  row.toggleAttribute('data-about', mark?.isAbout === true);
  row.toggleAttribute('data-passed', mark?.beside !== undefined);
  row.toggleAttribute('data-faint', mark?.beside?.startsWith('faint') === true);
  showTie(row.querySelector('.rowText'), mark?.beside);
  showTie(row.querySelector('.rowNotes'), mark?.below);
};

/** How far left of the text of a row its joining line is drawn. */
const beside = 12;

/** Where the joining line beside the text of a row starts, from the left of the window. */
export const tieStart = (text: Element): number => text.getBoundingClientRect().left - beside;
