import { expect, test } from 'vitest';

import { frameOf, frameOn } from './windowFrame.ts';

const usual = { width: 1280, height: 840 };
const first = { x: 0, y: 25, width: 1920, height: 1055 };
const second = { x: 1920, y: 0, width: 2560, height: 1440 };
const left = { x: 2000, y: 100, width: 1000, height: 700 };
const saved = { ...left, isMaximized: false };

test.for([
  ['as it was left', saved, [first, second], left],
  ['the usual size the first time', undefined, [first], usual],
  ['the usual size when its screen is gone', saved, [first], usual],
  [
    'half beside the screen, as it was left',
    { ...saved, x: 1500, y: 25 },
    [first],
    { ...left, x: 1500, y: 25 },
  ],
  ['the usual size when only its edge would show', { ...saved, x: 1900, y: 25 }, [first], usual],
  [
    'the usual size when its header is above the screen',
    { ...saved, x: 0, y: -80 },
    [first],
    usual,
  ],
  ['the usual size when it has no height', { ...saved, height: 0 }, [first, second], usual],
] as const)('opens the window %s', ([, window, screens, expected]) => {
  expect(frameOn(window, screens, true)).toEqual(expected);
});

test('keeps the size where the system places the window itself', () => {
  const below = { ...first, y: 1080 };

  expect(frameOn({ ...saved, x: 16, y: 10 }, [below], false)).toEqual({ width: 1000, height: 700 });
});

test('opens in the usual size when the saved one is too small to use', () => {
  expect(frameOn({ ...saved, width: 0 }, [first], false)).toEqual(usual);
});

/** A window that opened a little larger than what was asked for. */
const openWindow = (startsMaximized = false) => {
  const opened = { ...left, width: 1004, height: 704 };

  const now = {
    normal: opened,
    isMaximized: false,
    isMinimized: false,
    isVisible: true,
  };

  const read = frameOf(
    {
      isDestroyed: () => false,
      isVisible: () => now.isVisible,
      isFullScreen: () => false,
      isMinimized: () => now.isMinimized,
      isMaximized: () => now.isMaximized,
      getNormalBounds: () => now.normal,
    },
    left,
    startsMaximized,
    () => [first],
  );

  return { now, opened, read };
};

test('saves what the reader changed, and not what the system rounded', () => {
  const { now, opened, read } = openWindow();

  expect(read()).toEqual(saved);
  now.normal = { ...opened, x: 2001, height: 705 };
  expect(read()).toEqual({ ...saved, x: 2001 });
  now.normal = { ...opened, width: 900 };
  expect(read()).toEqual({ ...saved, width: 900 });
});

test('keeps the size to go back to when a maximized window is minimized', () => {
  const { now, opened, read } = openWindow();

  now.isMaximized = true;
  expect(read()).toEqual({ ...saved, isMaximized: true });

  now.normal = first;
  now.isMaximized = false;
  now.isMinimized = true;
  expect(read()).toEqual({ ...saved, isMaximized: true });

  now.isMaximized = true;
  now.isMinimized = false;
  now.normal = { ...first, width: 1888 };
  expect(read()).toEqual({ ...saved, isMaximized: true });

  now.normal = opened;
  now.isMaximized = false;
  expect(read()).toEqual(saved);
});

test('keeps the size when the system makes the window full screen without a word', () => {
  const { now, read } = openWindow();

  now.normal = first;
  expect(read()).toEqual(saved);
});

test('stays maximized when it closes before it shows', () => {
  const { now, read } = openWindow(true);

  now.isVisible = false;
  expect(read()).toEqual({ ...saved, isMaximized: true });
});
