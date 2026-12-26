import { Buffer } from 'node:buffer';

import { expect, test } from 'vitest';

import { isPicturePath } from './picturePath.ts';
import { pictureAddress } from './pictures.ts';

const box = (brands: string) =>
  Buffer.from('\0\0\0' + String.fromCodePoint(brands.length + 8) + 'ftyp' + brands, 'latin1');

const png = (width: number, height: number) => {
  const bytes = Buffer.alloc(33);

  bytes.write('\u0089PNG\r\n\u001A\n\0\0\0\rIHDR', 'latin1');
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);

  return bytes;
};

const sizedGif = (width: number, height: number) => {
  const bytes = Buffer.alloc(13);

  bytes.write('GIF89a', 'latin1');
  bytes.writeUInt16LE(width, 6);
  bytes.writeUInt16LE(height, 8);

  return bytes;
};

/** With a thumbnail in the first part, which has a size of its own. */
const jpeg = (width: number, height: number) => {
  const bytes = Buffer.alloc(45);

  bytes.write('\u00FF\u00D8\u00FF\u00E1\0\u0018Exif\0\0\u00FF\u00D8\u00FF\u00C0', 'latin1');
  bytes.write('\u00FF\u00C2\0\u0011\u0008', 28, 'latin1');
  bytes.writeUInt16BE(height, 33);
  bytes.writeUInt16BE(width, 35);

  return bytes;
};

const emptyWebp = (kind: string) => {
  const bytes = Buffer.alloc(30);

  bytes.write('RIFF\0\0\0\0WEBP' + kind, 'latin1');

  return bytes;
};

const lossyWebp = (width: number, height: number) => {
  const bytes = emptyWebp('VP8 ');

  bytes.writeUInt16LE(width, 26);
  bytes.writeUInt16LE(height, 28);

  return bytes;
};

const losslessWebp = (width: number, height: number) => {
  const bytes = emptyWebp('VP8L');

  bytes.writeUInt32LE((height - 1) * 16_384 + width - 1, 21);

  return bytes;
};

const extendedWebp = (width: number, height: number) => {
  const bytes = emptyWebp('VP8X');

  bytes.writeUIntLE(width - 1, 24, 3);
  bytes.writeUIntLE(height - 1, 27, 3);

  return bytes;
};

const avifSize = (width: number, height: number) => {
  const bytes = Buffer.alloc(20);

  bytes.write('\0\0\0\u0014ispe', 'latin1');
  bytes.writeUInt32BE(width, 12);
  bytes.writeUInt32BE(height, 16);

  return bytes;
};

const namedBox = (name: string, content: Buffer) => {
  const start = Buffer.alloc(8);

  start.writeUInt32BE(start.length + content.length);
  start.write(name, 4, 'latin1');

  return Buffer.concat([start, content]);
};

const longBox = (name: string, content: Buffer) => {
  const start = Buffer.alloc(16);

  start.writeUInt32BE(1);
  start.write(name, 4, 'latin1');
  start.writeBigUInt64BE(BigInt(start.length + content.length), 8);

  return Buffer.concat([start, content]);
};

/** Made of tiles, which have a size of their own. */
const description = (width: number, height: number) =>
  namedBox('meta', Buffer.concat([avifSize(512, 512), avifSize(width, height)]));

const avif = (width: number, height: number) =>
  Buffer.concat([box('avif\0\0\0\0'), description(width, height)]);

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

test.for([
  ['PNG', png],
  ['GIF', sizedGif],
  ['JPEG', jpeg],
  ['lossy WebP', lossyWebp],
  ['lossless WebP', losslessWebp],
  ['extended WebP', extendedWebp],
  ['AVIF', avif],
] as const)('refuses a small %s with too many pixels to draw', ([, picture]) => {
  expect(pictureAddress(picture(16_000, 16_000))).toBeUndefined();
  expect(pictureAddress(picture(8192, 8193))).toBeUndefined();
  expect(pictureAddress(picture(8192, 8192))).toContain('data:image/');
  expect(pictureAddress(picture(8000, 6000))).toContain('data:image/');
});

test.for([
  ['data', namedBox],
  ['data with a long length', longBox],
] as const)('reads the size of an AVIF with its %s first', ([, dataBox]) => {
  const start = box('avif\0\0\0\0');
  const data = dataBox('mdat', Buffer.concat([Buffer.from('meta'), avifSize(16_000, 16_000)]));
  const large = Buffer.concat([start, data, description(16_000, 16_000)]);
  const small = Buffer.concat([start, data, description(800, 600)]);

  expect(pictureAddress(large)).toBeUndefined();
  expect(pictureAddress(small)).toContain('data:image/avif;');
});

test.for([
  ['PNG', png, 20],
  ['GIF', sizedGif, 8],
  ['JPEG', jpeg, 33],
  ['lossy WebP', lossyWebp, 20],
  ['lossless WebP', losslessWebp, 20],
  ['extended WebP', extendedWebp, 20],
  ['AVIF', avif, 60],
] as const)('keeps a %s that ends before its size', ([, picture, length]) => {
  const whole = picture(16_000, 16_000);

  expect(pictureAddress(whole.subarray(0, length))).toContain('data:image/');
});
