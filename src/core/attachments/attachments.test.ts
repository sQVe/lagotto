import { expect, test } from 'vitest';

import { attachmentMarkdown, attachmentName, nameAttachments, safeName } from './attachments.ts';

const folder = '/home/a/.local/share/lagotto/attachments/' + '0a'.repeat(16) + '/';

test.for([
  ['Screenshot 2026-12-25 at 10.41 (2).png', 'Screenshot-2026-12-25-at-10.41-2-.png'],
  ['../../etc/passwd', 'etc-passwd'],
  ['.env', '.env'],
  ['..', 'file'],
  ['räksmörgås.txt', 'räksmörgås.txt'],
  ['a]b[c`.md', 'a-b-c-.md'],
  ['???', 'file'],
  ['', 'file'],
  ['a'.repeat(300) + '.png', 'a'.repeat(80) + '.png'],
])('turns the name %j into %j', ([name = '', expected]) => {
  expect(safeName(name)).toBe(expected);
});

test('knows the address of an attached file from any other', () => {
  expect(attachmentName(folder + 'shot.png')).toBe('shot.png');
  expect(attachmentName(folder + '..')).toBeUndefined();
  expect(attachmentName(folder + '../../comments/a.json')).toBeUndefined();
  expect(attachmentName('/home/a/shot.png')).toBeUndefined();
  expect(attachmentName('https://example.com/shot.png')).toBeUndefined();
});

test('quotes an address with a space, and shows only pictures', () => {
  const spaced = '/Users/a/Library/Application Support/lagotto/attachments/a/shot.png';

  expect(attachmentMarkdown({ path: folder + 'log.txt', isPicture: false })).toBe(
    '[log.txt](' + folder + 'log.txt)',
  );

  expect(attachmentMarkdown({ path: spaced, isPicture: true })).toBe(
    '![shot.png](<' + spaced + '>)',
  );
});

const attach = (path: string, isPicture = false) => attachmentMarkdown({ path, isPicture });

test('leaves only the names of attached files in a text', () => {
  const picture = attach(folder.replace('/a/', '/a b (c)/') + 'shot.png', true);
  const text = 'See [ ' + picture + ' and ' + attach(folder + 'log.txt') + ' in [docs](guide.md).';

  expect(nameAttachments(text)).toBe('See [ shot.png and log.txt in [docs](guide.md).');
});
