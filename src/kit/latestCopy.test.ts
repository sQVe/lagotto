import { expect, test } from 'vitest';

import { latestCopy } from './latestCopy.ts';

test('fails when the newest copy fails', async () => {
  await expect(latestCopy(Promise.reject(new Error('denied')))).rejects.toThrow('denied');
});

test('says so when a copy fails after a newer one started', async () => {
  const older = latestCopy(Promise.reject(new Error('denied')));
  const newer = latestCopy(Promise.resolve());

  await expect(older).resolves.toBe(false);
  await expect(newer).resolves.toBe(true);
});
