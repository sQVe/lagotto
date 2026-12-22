import { Buffer } from 'node:buffer';

const signatures: readonly { type: string; offset: number; bytes: string }[] = [
  { type: 'image/png', offset: 0, bytes: '\u0089PNG\r\n\u001A\n' },
  { type: 'image/jpeg', offset: 0, bytes: '\u00FF\u00D8\u00FF' },
  { type: 'image/gif', offset: 0, bytes: 'GIF8' },
  { type: 'image/webp', offset: 8, bytes: 'WEBP' },
  { type: 'image/x-icon', offset: 0, bytes: '\0\0\u0001\0' },
];

export const isPicturePath = (path: string): boolean =>
  /\.(?:png|jpe?g|gif|webp|avif|ico)$/iu.test(path);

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

/** The bytes as an image address. The name can lie, so the bytes decide the type. */
export const pictureAddress = (data: Uint8Array): string | undefined => {
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);

  const match = signatures.find(
    ({ offset, bytes: expected }) =>
      bytes.toString('latin1', offset, offset + expected.length) === expected,
  );

  const type = match?.type ?? (isAvif(bytes) ? 'image/avif' : undefined);

  return type === undefined ? undefined : 'data:' + type + ';base64,' + bytes.toString('base64');
};
