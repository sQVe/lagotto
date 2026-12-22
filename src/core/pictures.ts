import { Buffer } from 'node:buffer';

const signatures: readonly { type: string; offset: number; bytes: string }[] = [
  { type: 'image/png', offset: 0, bytes: '\u0089PNG\r\n\u001A\n' },
  { type: 'image/jpeg', offset: 0, bytes: '\u00FF\u00D8\u00FF' },
  { type: 'image/gif', offset: 0, bytes: 'GIF8' },
  { type: 'image/webp', offset: 8, bytes: 'WEBP' },
  { type: 'image/avif', offset: 4, bytes: 'ftypavif' },
  { type: 'image/avif', offset: 4, bytes: 'ftypavis' },
  { type: 'image/x-icon', offset: 0, bytes: '\0\0\u0001\0' },
];

export const isPicturePath = (path: string): boolean =>
  /\.(?:png|jpe?g|gif|webp|avif|ico)$/iu.test(path);

/** The bytes as an image address. The name can lie, so the bytes decide the type. */
export const pictureAddress = (data: Uint8Array): string | undefined => {
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);

  const match = signatures.find(
    ({ offset, bytes: expected }) =>
      bytes.toString('latin1', offset, offset + expected.length) === expected,
  );

  return match && 'data:' + match.type + ';base64,' + bytes.toString('base64');
};
