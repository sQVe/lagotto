import { Buffer } from 'node:buffer';

interface Format {
  readonly type: string;
  /** As the first bytes say it, or 0 when they do not. */
  readonly pixels?: (bytes: Buffer) => number;
}

interface Signature extends Format {
  readonly offset: number;
  readonly bytes: string;
}

/**
 * Drawing takes memory for each pixel, however small the file is, and comparing two versions holds up
 * the window. Photos of 50 million pixels stay below this.
 */
const pixelLimit = 67_108_864;

/** Where the width and the height are. In JPEG and AVIF, from the start of the part that has them. */
const places = {
  png: { width: 16, height: 20 },
  gif: { width: 6, height: 8 },
  jpeg: { width: 7, height: 5, end: 9 },
  avif: { width: 8, height: 12, end: 16 },
  lossyWebp: { width: 26, height: 28 },
  losslessWebp: { both: 21 },
  extendedWebp: { width: 24, height: 27, length: 3 },
};

const headLength = 30;

/** The first bytes. Zeros follow a file that ends too early, so that its size reads as nothing. */
const headOf = (bytes: Buffer) => {
  const head = Buffer.alloc(headLength);

  bytes.copy(head);

  return head;
};

const pngPixels = (bytes: Buffer) => {
  const { width, height } = places.png;
  const head = headOf(bytes);

  return head.readUInt32BE(width) * head.readUInt32BE(height);
};

const gifPixels = (bytes: Buffer) => {
  const { width, height } = places.gif;
  const head = headOf(bytes);

  return head.readUInt16LE(width) * head.readUInt16LE(height);
};

/** A side has 14 bits. The bits above them are of something else. */
const webpSides = 16_384;

const lossyWebpPixels = (bytes: Buffer) => {
  const { width, height } = places.lossyWebp;
  const head = headOf(bytes);

  return (head.readUInt16LE(width) % webpSides) * (head.readUInt16LE(height) % webpSides);
};

const losslessWebpPixels = (bytes: Buffer) => {
  const both = headOf(bytes).readUInt32LE(places.losslessWebp.both);
  const width = (both % webpSides) + 1;
  const height = (Math.floor(both / webpSides) % webpSides) + 1;

  return width * height;
};

const extendedWebpPixels = (bytes: Buffer) => {
  const { width, height, length } = places.extendedWebp;
  const head = headOf(bytes);

  return (head.readUIntLE(width, length) + 1) * (head.readUIntLE(height, length) + 1);
};

const jpegFrame = /^\u00FF[\u00C0-\u00C3\u00C5-\u00C7\u00C9-\u00CB\u00CD-\u00CF]$/u;

/** Goes from part to part, because a thumbnail inside one of them has a size of its own. */
const jpegPixels = (bytes: Buffer) => {
  const { width, height, end } = places.jpeg;
  let part = 2;

  while (part + end <= bytes.length) {
    const marker = bytes.toString('latin1', part, part + 2);

    if (jpegFrame.test(marker)) {
      return bytes.readUInt16BE(part + width) * bytes.readUInt16BE(part + height);
    }

    if (!marker.startsWith('\u00FF')) {
      return 0;
    }

    part += 2 + bytes.readUInt16BE(part + 2);
  }

  return 0;
};

const box = { name: 4, content: 8, longLength: 8, longContent: 16 };

/** Where the box that starts here ends. A length of 0 means the end of the file, and 1 a longer number. */
const boxEnd = (bytes: Buffer, start: number) => {
  const length = bytes.readUInt32BE(start);
  const long = length === 1 && start + box.longContent <= bytes.length;
  const all = long ? Number(bytes.readBigUInt64BE(start + box.longLength)) : length;

  return all < box.content ? bytes.length : Math.min(start + all, bytes.length);
};

/** Goes from box to box, because the image data can come first and hold any bytes. */
const avifDescription = (bytes: Buffer) => {
  let start = 0;

  while (start + box.content <= bytes.length) {
    const end = boxEnd(bytes, start);

    if (bytes.toString('latin1', start + box.name, start + box.content) === 'meta') {
      return bytes.subarray(start, end);
    }

    start = end;
  }

  return bytes.subarray(start);
};

/** The largest size the description names. The others are of tiles and thumbnails. */
const avifPixels = (bytes: Buffer) => {
  const { width, height, end } = places.avif;
  const description = avifDescription(bytes);
  let largest = 0;
  let size = description.indexOf('ispe');

  while (size !== -1 && size + end <= description.length) {
    const pixels = description.readUInt32BE(size + width) * description.readUInt32BE(size + height);

    largest = Math.max(largest, pixels);
    size = description.indexOf('ispe', size + end);
  }

  return largest;
};

/** The first one that matches counts. A browser draws no icon of more than 256 pixels a side. */
const signatures: readonly Signature[] = [
  { type: 'image/png', offset: 0, bytes: '\u0089PNG\r\n\u001A\n', pixels: pngPixels },
  { type: 'image/jpeg', offset: 0, bytes: '\u00FF\u00D8\u00FF', pixels: jpegPixels },
  { type: 'image/gif', offset: 0, bytes: 'GIF8', pixels: gifPixels },
  { type: 'image/webp', offset: 8, bytes: 'WEBPVP8 ', pixels: lossyWebpPixels },
  { type: 'image/webp', offset: 8, bytes: 'WEBPVP8L', pixels: losslessWebpPixels },
  { type: 'image/webp', offset: 8, bytes: 'WEBPVP8X', pixels: extendedWebpPixels },
  { type: 'image/webp', offset: 8, bytes: 'WEBP' },
  { type: 'image/x-icon', offset: 0, bytes: '\0\0\u0001\0' },
];

const avif: Format = { type: 'image/avif', pixels: avifPixels };

const brandLength = 4;
const firstBrand = 8;
const versionOffset = 12;

/** An AVIF file can name another main format and list AVIF only as one it is compatible with. */
const isAvif = (bytes: Buffer) => {
  if (bytes.toString('latin1', brandLength, firstBrand) !== 'ftyp') {
    return false;
  }

  const end = Math.min(bytes.readUInt32BE(0), bytes.length);

  for (let offset = firstBrand; offset + brandLength <= end; offset += brandLength) {
    const brand = bytes.toString('latin1', offset, offset + brandLength);

    const known = brand === 'avif' || brand === 'avis';

    if (known && offset !== versionOffset) {
      return true;
    }
  }

  return false;
};

/**
 * The bytes as an image address, unless they are too many pixels to draw. The name can lie, so the
 * bytes decide the type.
 */
export const pictureAddress = (data: Uint8Array): string | undefined => {
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);

  const match = signatures.find(
    ({ offset, bytes: expected }) =>
      bytes.toString('latin1', offset, offset + expected.length) === expected,
  );

  const format = match ?? (isAvif(bytes) ? avif : undefined);
  const pixels = format?.pixels?.(bytes) ?? 0;

  if (format === undefined || pixels > pixelLimit) {
    return undefined;
  }

  return 'data:' + format.type + ';base64,' + bytes.toString('base64');
};
