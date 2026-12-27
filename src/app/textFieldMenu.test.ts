import { expect, test, vi } from 'vitest';

import { textFieldMenu } from './textFieldMenu.ts';

const field = {
  isEditable: true,
  misspelledWord: '',
  dictionarySuggestions: [],
  editFlags: { canCut: true, canCopy: true, canPaste: true },
};

const labelsOf = (menu: ReturnType<typeof textFieldMenu>) =>
  menu.map(({ label, role, type }) => label ?? role ?? type);

test('offers Cut, Copy and Paste in a text field, and dims what cannot be done', () => {
  const editFlags = { canCut: false, canCopy: false, canPaste: true };
  const menu = textFieldMenu({ ...field, editFlags }, () => undefined);

  expect(menu).toEqual([
    { role: 'cut', enabled: false },
    { role: 'copy', enabled: false },
    { role: 'paste', enabled: true },
  ]);
});

test('offers corrections for a misspelled word first, and puts the picked one in its place', () => {
  const replace = vi.fn<(word: string) => void>();
  const wrong = { misspelledWord: 'mispeled', dictionarySuggestions: ['misspelled', 'dispelled'] };
  const menu = textFieldMenu({ ...field, ...wrong }, replace);

  expect(labelsOf(menu)).toEqual(['misspelled', 'dispelled', 'separator', 'cut', 'copy', 'paste']);

  menu[1]?.click?.();
  expect(replace).toHaveBeenCalledExactlyOnceWith('dispelled');
});

test('says so when a misspelled word has no corrections', () => {
  const menu = textFieldMenu({ ...field, misspelledWord: 'xqzt' }, () => undefined);

  expect(menu[0]).toEqual({ label: 'No spelling suggestions', enabled: false });
});

test('has nothing outside a text field', () => {
  expect(textFieldMenu({ ...field, isEditable: false }, () => undefined)).toEqual([]);
});
