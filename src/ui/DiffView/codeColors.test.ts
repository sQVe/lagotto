import { expect, test } from 'vitest';

import { shortLead } from './codeColors.ts';

test('shows a short start of a line as it is, and only the end of a longer one', () => {
  expect(shortLead('const a = ', 10)).toEqual({ before: 'const a = ', from: 0 });
  expect(shortLead('export const a = ', 10)).toEqual({ before: '…onst a = ', from: 7 });
});

test('never shows half of a character', () => {
  expect(shortLead('abc🚀12345678', 10).before).toMatch(/^…\P{Surrogate}12345678$/u);
});
