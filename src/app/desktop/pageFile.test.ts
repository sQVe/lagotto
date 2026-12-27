import { expect, it } from '@effect/vitest';

import { pageFile, pageUrl } from './pageFile.ts';

it.each([
  [pageUrl, '/built/page/index.html'],
  ['lagotto://app/assets/a%20b.js?worker', '/built/page/assets/a b.js'],
  ['lagotto://app/../../secret', '/built/page/secret'],
])('finds the file of %s', (address, file) => {
  expect(pageFile(address, '/built/page')).toBe(file);
});

it.each([
  'lagotto://app/..%2F..%2Fsecret',
  'lagotto://app/assets/..%2F..%2F..%2Fpage-secret',
  'lagotto://app/%2E%2E%2Fpage2/secret',
  'lagotto://app/a%00.js',
  'lagotto://app/%ff',
  'lagotto://other/index.html',
])('finds no file of %s', (address) => {
  expect(pageFile(address, '/built/page')).toBeUndefined();
});
