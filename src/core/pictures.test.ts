import { Buffer } from 'node:buffer';

import { expect, test } from 'vitest';

import { isPicturePath, pictureAddress } from './pictures.ts';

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
