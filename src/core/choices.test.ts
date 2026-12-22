import { expect, test } from 'vitest';

import { formatChoices, parseChoices } from './choices.ts';

test.for([
  ['{"version":2}', {}],
  ['{"version":2,"grouping":"kind"}', { grouping: 'kind' }],
  ['{"version":3,"wrap":false}', { wrap: false }],
  [
    '{"version":2,"grouping":"kind","markdown":"source","layout":"split","filesWidth":320}',
    { grouping: 'kind', markdown: 'source', layout: 'split', filesWidth: 320 },
  ],
] as const)('reads the saved choices in %s', ([text, saved]) => {
  expect(parseChoices(text)).toEqual({ state: 'saved', saved });
});

test.for([
  ['', 'damaged'],
  ['{"version":2,"grouping"', 'damaged'],
  ['{"grouping":"kind"}', 'damaged'],
  ['{"version":2,"grouping":"size"}', 'damaged'],
  ['{"version":2,"filesWidth":-320}', 'damaged'],
  ['{"version":2,"wrap":false}', 'damaged'],
  ['{"version":1,"grouping":"kind"}', 'retired'],
  ['{"version":3,"wrap":"yes"}', 'damaged'],
  ['{"version":4,"tabs":4}', 'newer'],
] as const)('reads %s as %s', ([text, state]) => {
  expect(parseChoices(text)).toEqual({ state });
});

test('reads back what it writes', () => {
  const saved = {
    grouping: 'kind',
    markdown: 'source',
    layout: 'unified',
    wrap: false,
    filesWidth: 320,
  } as const;

  expect(parseChoices(formatChoices(saved))).toEqual({ state: 'saved', saved });
});
