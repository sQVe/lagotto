import { expect, it } from 'vitest';

import { awayBranches } from './awayBranches.ts';
import { awayOn, workOn } from './branchWork.ts';

const place = { repository: '/work/.git', folder: '/work/topic', name: 'topic' };
const here = { folder: '/work/topic' };

const away = {
  computer: 'laptop',
  repository: '/work/.git',
  branch: 'topic',
  remote: 'example.com/acme/shop',
};

it('says that somebody works on a branch, also when other threads there are idle', () => {
  const idle = { title: 'Topic', state: 'idle', ...here } as const;
  const works = { title: 'Topic', state: 'works', elsewhere: away } as const;

  expect(workOn([idle, works], place)?.says).toBe('Working · laptop');
  expect(workOn([idle], place)?.says).toBe('Idle');
});

it('says nothing about other branches, folders and repositories', () => {
  const others = [
    { title: 'Topic', state: 'works', folder: '/work/other' },
    { title: 'Topic', state: 'works', elsewhere: { ...away, branch: 'other' } },
    { title: 'Topic', state: 'works', elsewhere: { ...away, repository: '/other/.git' } },
  ] as const;

  expect(workOn(others, place)).toBeUndefined();

  expect(
    workOn([{ title: 'Topic', state: 'works', elsewhere: away }], { ...place, name: undefined }),
  ).toBeUndefined();
});

it('names the computer only while nobody works on the branch here', () => {
  const there = { title: 'Topic', state: 'works', elsewhere: away } as const;

  expect(awayOn([there], place)).toEqual(away);
  expect(awayOn([there, { title: 'Topic', state: 'idle', ...here }], place)).toBeUndefined();
  expect(awayOn([], place)).toBeUndefined();
});

it('gets a branch from where the state in the list comes from', () => {
  const fork = { ...away, computer: 'server', remote: 'example.com/fork/shop' };

  const work = [
    { title: 'Topic', state: 'idle', elsewhere: away },
    { title: 'Topic', state: 'works', elsewhere: fork },
  ] as const;

  const [found] = awayBranches(work, [{ repository: away.repository, branches: [] }]);

  expect(found?.remote).toBe(fork.remote);
  expect(awayOn(work, place)).toEqual(fork);
});
