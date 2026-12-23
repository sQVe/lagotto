import { expect, test } from 'vitest';

import { formatChoices, parseChoices } from './choices.ts';

test.for([
  ['{"version":4}', {}],
  ['{"version":4,"grouping":"kind"}', { grouping: 'kind' }],
  ['{"version":5,"hidden":{"/a/.git":"*.snap"}}', { hidden: { '/a/.git': '*.snap' } }],
  [
    '{"version":4,"grouping":"kind","markdown":"source","layout":"split","filesWidth":320}',
    { grouping: 'kind', markdown: 'source', layout: 'split', filesWidth: 320 },
  ],
] as const)('reads the saved choices in %s', ([text, saved]) => {
  expect(parseChoices(text)).toEqual({ state: 'saved', saved });
});

test.for([
  ['', 'damaged'],
  ['{"version":4,"grouping"', 'damaged'],
  ['{"grouping":"kind"}', 'damaged'],
  ['{"version":4,"grouping":"size"}', 'damaged'],
  ['{"version":4,"filesWidth":-320}', 'damaged'],
  ['{"version":4,"hidden":{}}', 'damaged'],
  ['{"version":3,"grouping":"kind"}', 'retired'],
  ['{"version":5,"sidebar":"yes"}', 'damaged'],
  ['{"version":6,"tabs":4}', 'newer'],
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
    hidden: { '/a/.git': '*.snap, docs/' },
  } as const;

  expect(parseChoices(formatChoices(saved))).toEqual({ state: 'saved', saved });
});
