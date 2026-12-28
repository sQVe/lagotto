export const indentOf = (text: string, tabWidth: number): number => {
  let column = 0;

  for (const character of /^[\t ]*/u.exec(text)?.[0] ?? '') {
    column += character === '\t' ? tabWidth - (column % tabWidth) : 1;
  }

  return column;
};

/** The pieces of white space before the text of a line, or none when it has no text. */
const spacesBefore = (line: HTMLElement): Text[] => {
  const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
  const spaces: Text[] = [];

  for (let text = walker.nextNode(); text instanceof Text; text = walker.nextNode()) {
    const size = /^[\t ]*/u.exec(text.data)?.[0].length ?? 0;
    const reachesText = size < text.data.length;

    if (reachesText && size > 0) {
      text.splitText(size);
    }

    if (size > 0) {
      spaces.push(text);
    }

    if (reachesText) {
      return spaces;
    }
  }

  return [];
};

const keepTogether = (space: Text, index: number) => {
  if (space.parentElement?.hasAttribute('data-indent') !== true) {
    const part = document.createElement('span');

    part.dataset.indent = index === 0 ? 'first' : '';
    space.replaceWith(part);
    part.append(space);
  }
};

/**
 * Tells the style sheet how far in each line of a drawn page starts. It counts in characters, and a
 * space can be narrower than one.
 */
export const markIndents = (root: ShadowRoot, tabWidth: number, space: number): void => {
  root.querySelectorAll<HTMLElement>('[data-line]').forEach((line) => {
    const spaces = spacesBefore(line);

    if (spaces.length > 0) {
      const indent = spaces.map(({ data }) => data).join('');

      line.style.setProperty('--indent', String(indentOf(indent, tabWidth) * space));

      if (indent.includes('\t')) {
        line.style.setProperty('--tab', String(tabWidth * space));
      }

      spaces.forEach(keepTogether);
    }
  });
};
