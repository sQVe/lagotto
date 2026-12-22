import { expect, test } from 'vitest';

import { latestCopy } from './latestCopy.ts';

test('fails when the newest copy fails', async () => {
  await expect(latestCopy(Promise.reject(new Error('denied')))).rejects.toThrow('denied');
});

test('ignores a copy that fails after a newer one started', async () => {
  const older = latestCopy(Promise.reject(new Error('denied')));
  const newer = latestCopy(Promise.resolve());

  await expect(older).resolves.toBeUndefined();
  await expect(newer).resolves.toBeUndefined();
});
