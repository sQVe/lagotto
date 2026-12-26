import { describe, expect, test } from 'vitest';

import { changesWords, swapOf } from './swap.ts';

describe('swapOf', () => {
  test('finds the words that were replaced', () => {
    const now = '  const total = sum(items, tax);';

    expect(swapOf('  const total = add(items);', now)).toMatchObject({
      from: 'add(items',
      to: 'sum(items, tax',
      start: now.indexOf('sum'),
    });
  });

  test('takes whole words, not the letters that differ', () => {
    expect(swapOf('readFile(path)', 'readFiles(path)')).toMatchObject({
      from: 'readFile',
      to: 'readFiles',
    });
  });

  test('finds words that went without anything in their place', () => {
    expect(swapOf('\tawait save();', '\tsave();')).toMatchObject({
      from: 'await',
      to: '',
      start: 1,
    });
  });

  test('takes a letter outside English as a part of a word', () => {
    expect(swapOf("say('Går')", "say('Gör')")).toMatchObject({ from: 'Går', to: 'Gör' });
  });

  test.each([
    ['only added words', 'save();', 'await save();'],
    ['another indent', '  save();', '    save();'],
    ['only another sign', 'save(),', 'save();'],
    ['a very long line', 'a'.repeat(3000), 'b'],
  ])('finds nothing for %s', (_, old, now) => {
    expect(swapOf(old, now)).toBeUndefined();
  });
});

describe('changesWords', () => {
  test.each([
    ['the words themselves', "wait('30 s')", "wait('5 s, or less')", true],
    ['a part of them', "wait('30 s')", "wait('10 s')", true],
    ['more than them', "clock.wait('30 s');", 'clock.stop();', true],
    ['the whole line', "wait('30 s');", 'stop();', false],
    ['words beside them', "wait('30 s')", "rest('30 s')", false],
    ['words around them', "wait('30 s')", "rest(1, '30 s', 2)", false],
    ['longer words that hold them', "wait('130 s')", "wait('10 s')", false],
  ])('knows an edit of %s', (_, old, now, expected) => {
    const swap = swapOf(old, now);

    expect(swap && changesWords(swap, '30 s')).toBe(expected);
  });
});
