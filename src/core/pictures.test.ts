import { Buffer } from 'node:buffer';

import { expect, test } from 'vitest';

import { isPicturePath } from './picturePath.ts';
import { pictureAddress } from './pictures.ts';

const box = (brands: string) =>
  Buffer.from('\0\0\0' + String.fromCodePoint(brands.length + 8) + 'ftyp' + brands, 'latin1');

test('reads the image type from the bytes', () => {
  const gif = Buffer.from('GIF89a');
  const webp = Buffer.from('RIFF\0\0\0\0WEBP');

  expect(pictureAddress(gif)).toBe('data:image/gif;base64,' + gif.toString('base64'));
  expect(pictureAddress(webp)).toContain('data:image/webp;');
});

test('refuses bytes that are not a known image, whatever the file is called', () => {
  expect(isPicturePath('photo.PNG')).toBe(true);
  expect(isPicturePath('icon.svg')).toBe(false);

  expect(
    pictureAddress(Buffer.from('version https://git-lfs.github.com/spec/v1\n')),
  ).toBeUndefined();

  expect(pictureAddress(Buffer.from('<svg onload="alert(1)"/>'))).toBeUndefined();
  expect(pictureAddress(new Uint8Array())).toBeUndefined();
});

test('finds AVIF among the formats a file says it is compatible with', () => {
  expect(pictureAddress(box('avif\0\0\0\0'))).toContain('data:image/avif;');
  expect(pictureAddress(box('mif1\0\0\0\0miafavif'))).toContain('data:image/avif;');
  expect(pictureAddress(box('heic\0\0\0\0mif1heic'))).toBeUndefined();
  expect(pictureAddress(Buffer.concat([box('mif1\0\0\0\0'), Buffer.from('avif')]))).toBeUndefined();
});
