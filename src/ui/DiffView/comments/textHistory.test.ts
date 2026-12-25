import { expect, it } from 'vitest';

import { textHistory } from './textHistory.ts';

const held = (text: string) => ({ text, from: text.length, to: text.length });

it('undoes what was typed in one go, and brings it back', () => {
  const history = textHistory();

  history.record(held(''), { type: 'insertText', at: 0 });
  history.record(held('W'), { type: 'insertText', at: 100 });
  history.record(held('Wh'), { type: 'insertText', at: 1050 });

  expect(history.undo(held('Why'))).toEqual(held(''));
  expect(history.undo(held(''))).toBeUndefined();
  expect(history.redo(held(''))).toEqual(held('Why'));
  expect(history.redo(held('Why'))).toBeUndefined();
});

it('stops at a pause, and where the reader began to delete', () => {
  const history = textHistory();

  history.record(held(''), { type: 'insertText', at: 0 });
  history.record(held('One'), { type: 'insertText', at: 2000 });
  history.record(held('One two'), { type: 'deleteContentBackward', at: 2100 });

  expect(history.undo(held('One tw'))).toEqual(held('One two'));
  expect(history.undo(held('One two'))).toEqual(held('One'));
  expect(history.undo(held('One'))).toEqual(held(''));
});

it('forgets what was undone once the reader types something else', () => {
  const history = textHistory();

  history.record(held(''), { type: 'insertText', at: 0 });
  history.undo(held('One'));
  history.record(held(''), { type: 'insertText', at: 100 });

  expect(history.redo(held('Two'))).toBeUndefined();
  expect(history.undo(held('Two'))).toEqual(held(''));
});

it('brings back a text that the reader typed over at once', () => {
  const history = textHistory();

  history.record(held(''), { type: 'insertText', at: 0 });
  history.record({ text: 'hello', from: 0, to: 5 }, { type: 'insertText', at: 100 });
  history.record(held('x'), { type: 'insertText', at: 200 });

  expect(history.undo(held('xy'))).toEqual({ text: 'hello', from: 0, to: 5 });
  expect(history.undo(held('hello'))).toEqual(held(''));
});

it('starts a step where the cursor was moved to, and for every paste', () => {
  const history = textHistory();

  history.record(held('ab'), { type: 'insertText', at: 0 });
  history.record({ text: 'abc', from: 0, to: 0 }, { type: 'insertText', at: 100 });
  history.record(held('xabc'), { type: 'insertFromPaste', at: 200 });
  history.record(held('xabcd'), { type: 'insertFromPaste', at: 300 });

  expect(history.undo(held('xabcde'))).toEqual(held('xabcd'));
  expect(history.undo(held('xabcd'))).toEqual(held('xabc'));
  expect(history.undo(held('xabc'))).toEqual({ text: 'abc', from: 0, to: 0 });
  expect(history.undo({ text: 'abc', from: 0, to: 0 })).toEqual(held('ab'));
});

it('deletes forward in one step', () => {
  const history = textHistory();

  history.record({ text: 'abc', from: 0, to: 0 }, { type: 'deleteContentForward', at: 0 });
  history.record({ text: 'bc', from: 0, to: 0 }, { type: 'deleteContentForward', at: 100 });

  expect(history.undo({ text: 'c', from: 0, to: 0 })?.text).toBe('abc');
});

it('passes over a change that left the text as it was', () => {
  const history = textHistory();

  history.record(held(''), { type: 'insertText', at: 0 });
  history.record(held('One'), { type: 'compositionstart', at: 100 });

  expect(history.undo(held('One'))).toEqual(held(''));
});
