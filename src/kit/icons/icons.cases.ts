import type { Example } from '@sqve/stomme-ui-library';
import { viewExamplesOf } from '@sqve/stomme-ui-library/effect-ui';
import { Schema } from 'effect';

import { drawIcon } from './iconElement.ts';
import { icons } from './icons.ts';

const example = viewExamplesOf('Icon', Schema.Null);

export const examples: readonly Example[] = [
  {
    ...example('all', null, 'Every icon, with its name in the code.', (h) => {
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
