import { Schema } from 'effect';

import { examplesOf } from '../example.ts';
import type { Example } from '../example.ts';
import { drawIcon } from './iconElement.ts';
import { icons } from './icons.ts';

const example = examplesOf('Icon', Schema.Null);

export const examples: readonly Example[] = [
  {
    ...example('all', 'Every icon, with its name in the code.', null, (h) => {
      const items = Object.entries(icons).map(([name, lines]) =>
        h.li
          .class('libraryBeside')
          .children(h.span.class('buttonIcon').children(drawIcon(h, lines)), name),
      );

      return h.ul.class('libraryIcons').children(items);
    }),
    width: 'wide',
  },
];
