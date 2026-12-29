import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, it } from 'vitest';

import { sendFolder, takeFolder } from './sentFolder.ts';

let runFolder = '';

beforeEach(() => {
  runFolder = mkdtempSync(join(tmpdir(), 'lagotto-sent-'));
});

afterEach(() => {
  rmSync(runFolder, { recursive: true, force: true });
});

it('gives a folder once, and leaves no files', () => {
  const sent = sendFolder(runFolder, '/work/shop');

  expect(sent.isWaiting()).toBe(true);
  expect(takeFolder(runFolder)).toBe('/work/shop');
  expect(sent.isWaiting()).toBe(false);
  expect(takeFolder(runFolder)).toBeUndefined();
  expect(readdirSync(runFolder)).toEqual([]);
});

it('gives the last folder, which only its sender takes back', () => {
  const first = sendFolder(runFolder, '/work/shop');
  const last = sendFolder(runFolder, '/work/notes');

  expect(first.isWaiting()).toBe(false);
  first.takeBack();
  expect(last.isWaiting()).toBe(true);
  last.takeBack();
  expect(takeFolder(runFolder)).toBeUndefined();
});

it('gives nothing for a file that it cannot read', () => {
  writeFileSync(join(runFolder, 'open.json'), '{');
  expect(takeFolder(runFolder)).toBeUndefined();
});
