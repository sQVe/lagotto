import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { paceHeldKeys } from './heldKeys.ts';

class FakeElement {
  matches(selector: string): boolean {
    return selector.includes('textarea');
  }
}

const target = new EventTarget();

let page = new AbortController();
let frames: (() => void)[] = [];
let taken: string[] = [];

const draw = () => {
  const due = frames;

  frames = [];

  due.forEach((run) => {
    run();
  });
};

const press = (key: string, repeat: boolean, path: readonly unknown[] = []) => {
  const event = new Event('keydown', { cancelable: true });

  Object.assign(event, { key, repeat, composedPath: () => path });
  target.dispatchEvent(event);

  return event;
};

beforeEach(() => {
  page = new AbortController();
  frames = [];
  taken = [];
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('addEventListener', target.addEventListener.bind(target));
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run));

  vi.stubGlobal('cancelAnimationFrame', (frame: number) => {
    frames = frames.filter((_, index) => index + 1 !== frame);
  });

  paceHeldKeys(page.signal);

  target.addEventListener(
    'keydown',
    (event) => {
      taken.push((event as KeyboardEvent).key);
    },
    { signal: page.signal },
  );
});

afterEach(() => {
  page.abort();
  vi.unstubAllGlobals();
});

test('a held key waits until the last step is drawn, and then goes on', () => {
  press('j', false);
  expect(press('j', true).defaultPrevented).toBe(true);
  expect(taken).toEqual(['j']);
  draw();
  press('j', true);
  expect(taken).toEqual(['j', 'j']);
  press('j', true);
  expect(taken).toEqual(['j', 'j']);
});

test('separate presses never wait', () => {
  press('j', false);
  press('J', false);
  press('n', false);
  expect(taken).toEqual(['j', 'J', 'n']);
});

test('a letter held in a text field is typed every time', () => {
  const field = [new FakeElement()];

  press('j', false, field);
  expect(press('j', true, field).defaultPrevented).toBe(false);
  expect(taken).toEqual(['j', 'j']);
});

test('other keys do not wait', () => {
  press('ArrowDown', false);
  press('ArrowDown', true);
  expect(taken).toEqual(['ArrowDown', 'ArrowDown']);
});
