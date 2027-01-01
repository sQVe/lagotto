import { expect, it } from 'vitest';

import { workOn } from './branchWork.ts';

const place = { repository: '/work/.git', folder: '/work/topic', name: 'topic' };
const here = { folder: '/work/topic' };
const away = { computer: 'laptop', repository: '/work/.git', branch: 'topic' };

it('says what matters most when several threads work on a branch', () => {
  const idle = { state: 'idle', ...here } as const;
  const works = { state: 'works', elsewhere: away } as const;
  const asks = { state: 'asks', ...here } as const;

  expect(workOn([idle, works, asks], place)?.says).toBe('Needs you');
  expect(workOn([idle, works], place)?.says).toBe('Working · laptop');
  expect(workOn([idle], place)?.says).toBe('Idle');
});

it('says nothing about other branches, folders and repositories', () => {
  const others = [
    { state: 'works', folder: '/work/other' },
    { state: 'works', elsewhere: { ...away, branch: 'other' } },
    { state: 'works', elsewhere: { ...away, repository: '/other/.git' } },
  ] as const;

  expect(workOn(others, place)).toBeUndefined();

  expect(
    workOn([{ state: 'works', elsewhere: away }], { ...place, name: undefined }),
  ).toBeUndefined();
});
