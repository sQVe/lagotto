import { readFileSync } from 'node:fs';

import { expect, test } from 'vitest';

import {
  applyChanges,
  formatChoices,
  formatSettings,
  parseChoices,
  parseSettings,
  withoutChanges,
} from './choices.ts';

// Lets Vitest's `--changed` see files this test reads without importing them.
import.meta.glob('./fixtures/*.json', { query: '?raw' });

test.for([
  ['{"version":5,"grouping":"kind"}', { grouping: 'kind' }],
  ['{"version":6}', {}],
  ['{"version":6,"grouping":"kind"}', { grouping: 'kind' }],
  ['{"version":6,"sidebar":false}', { sidebar: false }],
  ['{"version":6,"hideWhitespace":false}', { hideWhitespace: false }],
  ['{"version":6,"hidden":{"/a/.git":"*.snap"}}', { hidden: { '/a/.git': '*.snap' } }],
  ['{"version":7,"hideEverywhere":"*.snap"}', { hideEverywhere: '*.snap' }],
  ['{"version":9,"opened":["/a/.git"]}', { opened: ['/a/.git'] }],
  ['{"version":10,"removed":["/a/.git"]}', { removed: ['/a/.git'] }],
  ['{"version":11,"names":{"/a/.git":"Shop"}}', { names: { '/a/.git': 'Shop' } }],
  [
    '{"version":6,"grouping":"kind","markdown":"source","layout":"split","filesWidth":320}',
    { grouping: 'kind', markdown: 'source', layout: 'split', filesWidth: 320 },
  ],
] as const)('reads the saved choices in %s', ([text, saved]) => {
  expect(parseChoices(text)).toEqual({ state: 'saved', saved });
});

test.for([
  ['', 'damaged'],
  ['{"version":6,"grouping"', 'damaged'],
  ['{"grouping":"kind"}', 'damaged'],
  ['{"version":6,"grouping":"size"}', 'damaged'],
  ['{"version":6,"filesWidth":-320}', 'damaged'],
  ['{"version":7,"tabWidth":4}', 'damaged'],
  ['{"version":8,"tabWidth":5}', 'damaged'],
  ['{"version":8,"textSize":9}', 'damaged'],
  ['{"version":8,"textSize":25}', 'damaged'],
  ['{"version":6,"hideEverywhere":""}', 'damaged'],
  ['{"version":5,"hidden":{}}', 'damaged'],
  ['{"version":4,"grouping":"kind"}', 'retired'],
  ['{"version":6,"sidebar":"yes"}', 'damaged'],
  ['{"version":8,"opened":[]}', 'damaged'],
  ['{"version":9,"removed":[]}', 'damaged'],
  ['{"version":10,"names":{}}', 'damaged'],
  ['{"version":11,"compareWith":{}}', 'damaged'],
  ['{"version":13,"tabs":4}', 'newer'],
] as const)('reads %s as %s', ([text, state]) => {
  expect(parseChoices(text)).toEqual({ state });
});

test('reads back what it writes', () => {
  const saved = {
    grouping: 'kind',
    markdown: 'source',
    layout: 'unified',
    wrap: false,
    hideWhitespace: false,
    sidebar: false,
    filesWidth: 320,
    hidden: { '/a/.git': '*.snap, docs/' },
    opened: ['/a/.git', '/b/.git'],
    removed: ['/b/.git'],
    names: { '/a/.git': 'Shop' },
    compareWith: { '/a/.git': 'dev' },
    hideEverywhere: 'dist/',
    font: 'My "best" font',
    textSize: 24,
    tabWidth: 8,
    syntaxTheme: 'solarized',
  } as const;

  expect(parseChoices(formatChoices(saved))).toEqual({ state: 'saved', saved });
});

test('reads back the settings it writes', () => {
  const saved = {
    rendered: false,
    layout: 'unified',
    oneFile: true,
    wrap: false,
    hideWhitespace: false,
    hideEverywhere: 'dist/',
    font: 'My "best" font',
    textSize: 24,
    tabWidth: 8,
    syntaxTheme: 'solarized',
    editor: 'kitty nvim +{line} {file}',
    commentKey: 'enter',
    letters: false,
  } as const;

  expect(parseSettings(formatSettings(saved))).toEqual({ state: 'saved', saved });
});

test.for([
  ['{"version":1,"wrap":false}', { state: 'saved', saved: { wrap: false } }],
  ['{"version":1,"oneFile":true}', { state: 'damaged' }],
  ['{"version":2,"oneFile":true}', { state: 'saved', saved: { oneFile: true } }],
  ['{"version":2,"editor":"ed {file}"}', { state: 'damaged' }],
  ['{"version":3,"editor":"ed {file}"}', { state: 'saved', saved: { editor: 'ed {file}' } }],
  ['{"version":3,"commentKey":"enter"}', { state: 'damaged' }],
  ['{"version":4,"commentKey":"enter"}', { state: 'saved', saved: { commentKey: 'enter' } }],
  ['{"version":4,"letters":false}', { state: 'damaged' }],
  ['{"version":5,"letters":false}', { state: 'saved', saved: { letters: false } }],
  ['{"version":5,"layout":"split"}', { state: 'saved', saved: { layout: 'split' } }],
  ['{"version":5,"layout":"connected"}', { state: 'damaged' }],
  ['{"version":6,"layout":"connected"}', { state: 'saved', saved: { layout: 'connected' } }],
  ['{"version":7}', { state: 'newer' }],
] as const)('reads the settings in %s', ([text, parsed]) => {
  expect(parseSettings(text)).toEqual(parsed);
});

test.for([
  [4, {}],
  [5, { letters: false }],
  [6, { letters: false, layout: 'connected' }],
] as const)('keeps every setting of a file of version %s', ([version, added]) => {
  const text = readFileSync(`src/core/choices/fixtures/settingsVersion${version}.json`, 'utf8');
  const shared = { wrap: false, oneFile: true, editor: 'zed {file}:{line}', commentKey: 'enter' };

  expect(parseSettings(text)).toEqual({ state: 'saved', saved: { ...shared, ...added } });
});

test('keeps what other repositories hide when one of them changes', () => {
  const before = { wrap: true, elsewhere: { a: '1', b: '2' } };

  expect(applyChanges(before, { elsewhere: { b: '3' } })).toEqual({
    wrap: true,
    elsewhere: { a: '1', b: '3' },
  });

  expect(applyChanges(before, { wrap: false })).toEqual({ ...before, wrap: false });
});

test.for([
  [{ hide: 'docs/' }, { hideAlso: ['*.snap'] }, { hide: 'docs/, *.snap' }],
  [{}, { hideAlso: ['*.snap'] }, { hideAlso: ['*.snap'] }],
  [{ hideAlso: ['docs/'] }, { hideAlso: ['*.snap'] }, { hideAlso: ['docs/', '*.snap'] }],
  [{ hideAlso: ['docs/'] }, { wrap: false }, { hideAlso: ['docs/'], wrap: false }],
  [{ hide: 'docs/' }, { hide: '', hideAlso: ['*.snap'] }, { hide: '' }],
  [{ names: { a: 'A', b: 'B' } }, { names: { b: '' } }, { names: { a: 'A', b: '' } }],
  [
    { names: { a: 'A' }, compareWith: { a: 'dev' } },
    { compareWith: { b: 'next' } },
    { names: { a: 'A' }, compareWith: { a: 'dev', b: 'next' } },
  ],
  [
    { elsewhere: { a: 'docs/' }, alsoElsewhere: { b: ['*.md'] } },
    { alsoElsewhere: { a: ['*.snap'], b: ['*.snap'] } },
    { elsewhere: { a: 'docs/, *.snap' }, alsoElsewhere: { b: ['*.md', '*.snap'] } },
  ],
] as const)('puts on top of %j the changes %j', ([onto, changes, changed]) => {
  expect(applyChanges(onto, changes)).toEqual(changed);
});

test.for([
  [{ hideAlso: ['docs/', '*.snap'] }, { hideAlso: ['docs/'] }, { hideAlso: ['*.snap'] }],
  [{ hideAlso: ['docs/'] }, { hideAlso: ['docs/'] }, {}],
  [{ hide: '*.lock', wrap: true }, { hide: '*.loc', wrap: true }, { hide: '*.lock' }],
  [
    { elsewhere: { a: '*.lock', b: '*.md' } },
    { elsewhere: { a: '*.loc', b: '*.md' } },
    { elsewhere: { a: '*.lock' } },
  ],
  [{ hideAlso: ['*.snap'] }, { hide: 'docs/' }, { hideAlso: ['*.snap'] }],
  [{ names: { a: 'Sho', b: 'B' } }, { names: { a: 'Sh', b: 'B' } }, { names: { a: 'Sho' } }],
  [{ compareWith: { a: 'dev' } }, { compareWith: { a: 'de' } }, { compareWith: { a: 'dev' } }],
  [{ hideAlso: ['docs/', '*.snap'] }, { hide: '*.yaml, docs/' }, { hideAlso: ['*.snap'] }],
  [
    { alsoElsewhere: { a: ['docs/', '*.snap'], b: ['*.md'] } },
    { elsewhere: { b: '*.md' }, alsoElsewhere: { a: ['docs/'] } },
    { alsoElsewhere: { a: ['*.snap'] } },
  ],
  [{ hide: 'docs/', wrap: false }, { hideAlso: ['docs/'], wrap: false }, { hide: 'docs/' }],
] as const)('takes out of the unsaved %j the saved %j', ([unsaved, saved, left]) => {
  expect(withoutChanges(unsaved, saved)).toEqual(left);
});
