import { createHash } from 'node:crypto';

const firstPort = 18000;

export const portCount = 3000;

// Keep the whole range above reserved browser ports.
export const portFor = (root: string, offset?: number, attempt = 0): number => {
  const hash = createHash('sha256').update(root).digest();
  const start = offset ?? hash.readUInt32BE();
  const position = ((start % portCount) + portCount + attempt) % portCount;

  return firstPort + position;
};
