import { builtExamplesOf } from '@sqve/stomme-ui-library';
import type { Example } from '@sqve/stomme-ui-library';

import type { ShownComment } from '../../../core/review.ts';
import { commentBox } from './box.ts';

const example = builtExamplesOf('Comment');
const firstLine = 12;
const lastLine = 24;

const comment = {
  kind: 'lines',
  id: 'example',
  index: 0,
  lines: { old: [], new: [[firstLine, firstLine]] },
  under: 'new',
  text: 'Can this fail when the list is empty?',
} as const;

const box = (shown: typeof ShownComment.Type, problem = '') => {
  const { element, field, say } = commentBox(
    shown,
    {
      type: () => undefined,
      remove: () => undefined,
      leave: () => {
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      },
      saveKey: () => 'enter',
      focus: () => {
        element.dataset['open'] = '';
      },
      blur: () => {
        delete element.dataset['open'];
      },
      attached: () => undefined,
      point: () => undefined,
    },
    {
      attach: () => Promise.reject(new Error('The library keeps no files.')),
      readPicture: () => Promise.reject(new Error('The library has no pictures.')),
    },
  );

  say(problem);
  element.classList.add('libraryWhole');

  return {
    element,
    close: () => {
      field.close();
    },
  };
};

export const examples: readonly Example[] = [
  {
    ...example('standard', 'The text, with a bin after it. Press the text to edit it.', () =>
      box(comment),
    ),
    width: 'wide',
  },
  {
    ...example('empty', 'How to cancel, in place of the bin.', () => box({ ...comment, text: '' })),
    width: 'wide',
  },
  {
    ...example('markdown', 'Draws the Markdown, and shows its marks where you write.', () =>
      box({
        ...comment,
        text: '**Rename** this to `readFiles`:\n\n- it reads more than one\n- [the guide](https://example.com) says so',
      }),
    ),
    width: 'wide',
  },
  {
    ...example('severalPlaces', 'Says which lines it is about.', () =>
      box({
        ...comment,
        lines: {
          old: [],
          new: [
            [firstLine, firstLine],
            [lastLine, lastLine],
          ],
        },
      }),
    ),
    width: 'wide',
  },
  {
    ...example('changed', 'Says that the line changed, and shows what it was.', () =>
      box({ ...comment, was: ['const first = files[0];'] }),
    ),
    width: 'wide',
  },
  {
    ...example('wholeFile', 'No line joins it to the code.', () =>
      box({ kind: 'file', id: 'example', index: 0, text: 'Is this file still needed?' }),
    ),
    width: 'wide',
  },
  {
    ...example('failed', 'What went wrong, in red below the text.', () =>
      box(comment, 'Could not attach plan.pdf. It is too large.'),
    ),
    width: 'wide',
  },
  {
    ...example('narrow', 'The text wraps, and the bin stays beside it.', () =>
      box({
        ...comment,
        text: 'This reads every file before it shows the first one, so a large review starts slowly. Can it show them as they come?',
      }),
    ),
    width: 'narrow',
  },
];
