import { expect, test } from 'vitest';

import { formatChoices, parseChoices } from './choices.ts';

test.for([
  ['{"version":3}', {}],
  ['{"version":3,"grouping":"kind"}', { grouping: 'kind' }],
  ['{"version":4,"sidebar":false}', { sidebar: false }],
  [
    '{"version":3,"grouping":"kind","markdown":"source","layout":"split","filesWidth":320}',
    { grouping: 'kind', markdown: 'source', layout: 'split', filesWidth: 320 },
  ],
] as const)('reads the saved choices in %s', ([text, saved]) => {
  expect(parseChoices(text)).toEqual({ state: 'saved', saved });
});

test.for([
  ['', 'damaged'],
  ['{"version":3,"grouping"', 'damaged'],
  ['{"grouping":"kind"}', 'damaged'],
  ['{"version":3,"grouping":"size"}', 'damaged'],
  ['{"version":3,"filesWidth":-320}', 'damaged'],
  ['{"version":3,"sidebar":false}', 'damaged'],
  ['{"version":2,"grouping":"kind"}', 'retired'],
  ['{"version":4,"sidebar":"yes"}', 'damaged'],
  ['{"version":5,"tabs":4}', 'newer'],
] as const)('reads %s as %s', ([text, state]) => {
  expect(parseChoices(text)).toEqual({ state });
});

test('reads back what it writes', () => {
  const saved = {
    grouping: 'kind',
    markdown: 'source',
    layout: 'unified',
    wrap: false,
    sidebar: false,
    filesWidth: 320,
  } as const;

  expect(parseChoices(formatChoices(saved))).toEqual({ state: 'saved', saved });
});
