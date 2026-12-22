import { expect, test } from 'vitest';

import { formatChoices, parseChoices } from './choices.ts';

test.for([
  ['{"version":1}', {}],
  ['{"version":1,"grouping":"kind"}', { grouping: 'kind' }],
  ['{"version":2,"layout":"split"}', { layout: 'split' }],
  [
    '{"version":1,"grouping":"kind","markdown":"source","filesWidth":320}',
    { grouping: 'kind', markdown: 'source', filesWidth: 320 },
  ],
] as const)('reads the saved choices in %s', ([text, saved]) => {
  expect(parseChoices(text)).toEqual({ state: 'saved', saved });
});

test.for([
  ['', 'damaged'],
  ['{"version":1,"grouping"', 'damaged'],
  ['{"grouping":"kind"}', 'damaged'],
  ['{"version":1,"grouping":"size"}', 'damaged'],
  ['{"version":1,"filesWidth":-320}', 'damaged'],
  ['{"version":1,"layout":"split"}', 'damaged'],
  ['{"version":0,"grouping":"kind"}', 'retired'],
  ['{"version":2,"layout":"wide"}', 'damaged'],
  ['{"version":3,"wrap":true}', 'newer'],
] as const)('reads %s as %s', ([text, state]) => {
  expect(parseChoices(text)).toEqual({ state });
});

test('reads back what it writes', () => {
  const saved = {
    grouping: 'kind',
    markdown: 'source',
    layout: 'unified',
    filesWidth: 320,
  } as const;

  expect(parseChoices(formatChoices(saved))).toEqual({ state: 'saved', saved });
});
