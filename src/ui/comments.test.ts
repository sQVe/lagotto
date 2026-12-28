import { expect, it } from 'vitest';

import {
  changeComment,
  dropComments,
  failSave,
  finishSave,
  loadComments,
  startSave,
  undoDelete,
} from './comments.ts';
import type { Commented } from './comments.ts';

const about = {
  kind: 'lines' as const,
  index: 0,
  lines: { old: [], new: [[3, 3] as const] },
  under: 'new' as const,
};

const comment = (id: string, text: string) => ({ ...about, id, text });

const inFile = (index: number, id: string, text: string) => ({ ...comment(id, text), index });

const oneFurther = (index: number) => index + 1;

const nothing: Commented = {
  comments: [],
  confirmedComments: [],
  commentNotice: undefined,
  unsavedComments: [],
  savingComments: false,
  commentsProblem: undefined,
  deletedComments: [],
};

const texts = (all: readonly { readonly text: string }[]) => all.map(({ text }) => text);

it('saves the latest text once the save before it is done', () => {
  const first = startSave(changeComment(nothing, comment('a', 'W')));

  const typed = startSave(
    changeComment(changeComment(first.model, comment('a', 'Wh')), comment('a', 'Why')),
  );

  expect(first.saves.map(texts)).toEqual([['W']]);
  expect(typed.saves).toEqual([]);

  const next = startSave(finishSave(typed.model, []));

  expect(next.saves.map(texts)).toEqual([['Why']]);
  expect(startSave(finishSave(next.model, [])).saves).toEqual([]);
});

it('keeps a text that could not be saved, unless there is a newer one', () => {
  const both = changeComment(changeComment(nothing, comment('a', 'One')), comment('b', 'Two'));
  const { model, saves } = startSave(both);
  const typed = changeComment(model, comment('a', 'One more'));
  const failed = failSave(typed, saves[0] ?? [], 'Disk is full.');

  expect(failed.commentsProblem).toBe('Disk is full.');
  expect(texts(failed.unsavedComments)).toEqual(['Two', 'One more']);
  expect(finishSave(failed, []).commentsProblem).toBeUndefined();
});

it('brings back deleted comments one by one, the last one first', () => {
  const both = changeComment(changeComment(nothing, comment('a', 'One')), comment('b', 'Two'));
  const none = dropComments(dropComments(both, [comment('a', 'One')]), [comment('b', 'Two')]);

  expect(none.comments).toEqual([]);
  expect(texts(none.unsavedComments)).toEqual(['', '']);

  const one = undoDelete(none);

  expect(texts(one.comments)).toEqual(['Two']);
  expect(texts(one.unsavedComments)).toEqual(['', 'Two']);
  expect(texts(undoDelete(one).comments)).toEqual(['One', 'Two']);
  expect(undoDelete(nothing)).toEqual(nothing);
});

it('puts a deleted comment back between the others, in the order they were written', () => {
  const all = ['One', 'Two', 'Three'].map((text) => comment(text, text));
  const written = all.reduce(changeComment, nothing);
  const deleted = dropComments(dropComments(written, all.slice(0, 1)), all.slice(1, 2));
  const later = changeComment(deleted, comment('Four', 'Four'));

  const one = undoDelete(later);

  expect(texts(one.comments)).toEqual(['Two', 'Three', 'Four']);
  expect(texts(undoDelete(one).comments)).toEqual(['One', 'Two', 'Three', 'Four']);
});

it('brings back comments deleted together at once, in order, also after a newer version', () => {
  const all = [inFile(0, 'a', 'One'), inFile(0, 'b', ' '), inFile(1, 'c', 'Three')];
  const earlier = dropComments(nothing, [inFile(0, 'd', 'Earlier')]);
  const none = dropComments({ ...earlier, comments: all }, all);
  const back = undoDelete(loadComments(none, { shown: [] }, oneFurther));

  expect(none.comments).toEqual([]);
  expect(texts(none.unsavedComments)).toEqual(['', '', '', '']);
  expect(back.comments).toEqual([inFile(1, 'a', 'One'), inFile(2, 'c', 'Three')]);
  expect(texts(undoDelete(back).comments)).toEqual(['Earlier', 'One', 'Three']);
});

it('does not offer to bring back a comment that never had text', () => {
  expect(dropComments(nothing, [comment('a', ' ')]).deletedComments).toEqual([]);
});

it('does not save the old code of a comment again', () => {
  const { saves } = startSave(changeComment(nothing, { ...comment('a', 'Why?'), was: ['old'] }));

  expect(saves[0]?.[0]).toEqual(comment('a', 'Why?'));
});

it('goes on with the comments of a newer version, and with text that is not saved', () => {
  const old = [inFile(0, 'a', 'One'), inFile(0, 'b', 'Two'), inFile(1, 'c', 'Three')];
  const typed = changeComment({ ...nothing, comments: old }, inFile(0, 'a', 'One more'));
  const deleted = dropComments(typed, [inFile(0, 'b', 'Two')]);
  const shown = [inFile(1, 'a', 'One'), inFile(1, 'b', 'Two'), inFile(2, 'c', 'Three')];
  const next = loadComments(deleted, { shown }, oneFurther);

  expect(next.comments).toEqual([inFile(1, 'a', 'One more'), inFile(2, 'c', 'Three')]);
  expect(next.unsavedComments).toEqual([inFile(1, 'a', 'One more'), inFile(1, 'b', '')]);
  expect(next.deletedComments).toMatchObject([{ comments: [inFile(1, 'b', 'Two')] }]);
});

it('keeps a deleted comment while its file is gone, and finds it again with the file', () => {
  const deleted = dropComments(nothing, [inFile(1, 'a', 'One')]);
  const gone = loadComments(deleted, { shown: [] }, () => undefined);
  const unsaved = [{ ...inFile(2, 'a', ''), lines: { old: [], new: [[7, 7]] as const } }];
  const back = undoDelete(loadComments(gone, { shown: [], unsaved }, () => undefined));

  expect(gone.deletedComments.map(({ comments }) => texts(comments))).toEqual([['One']]);
  expect(back.comments).toEqual([{ ...unsaved[0], text: 'One' }]);
});

it('leaves out the comments of a file that is gone', () => {
  const typed = changeComment(nothing, comment('a', 'One'));
  const next = loadComments(typed, { shown: [], problem: 'Unread' }, () => undefined);

  expect(next).toMatchObject({ comments: [], unsavedComments: [], commentsProblem: 'Unread' });
});

it('keeps a new comment on the review, and one on a file that moved, when a newer version loads', () => {
  const onReview = { kind: 'review' as const, id: 'r', text: 'Good split.' };
  const onFile = { kind: 'file' as const, id: 'f', index: 0, text: 'Move this.' };
  const typed = changeComment(changeComment(nothing, onReview), onFile);
  const moved = { ...onFile, index: 1 };

  expect(loadComments(typed, { shown: [] }, oneFurther)).toMatchObject({
    comments: [onReview, moved],
    unsavedComments: [onReview, moved],
  });

  expect(loadComments(typed, { shown: [] }, () => undefined).comments).toEqual([onReview]);
});

it('keeps the previous text across a load with unsaved edits and an undo', () => {
  const first = comment('a', 'First');
  const second = comment('b', 'Second');
  const typed = comment('a', 'Typing');
  const newer = comment('b', 'Newer');
  const initial = loadComments(nothing, { shown: [first] }, oneFurther);

  const split = finishSave(changeComment(initial, typed), [
    { id: 'a', target: 'b', text: 'Second' },
  ]);

  const next = loadComments(split, { shown: [first, newer] }, oneFurther);

  expect(next.comments).toEqual([{ ...first, id: 'b' }, typed]);
  expect(startSave(next).saves).toEqual([[{ ...typed, target: 'b', before: second.text }]]);

  const dropped = dropComments(split, [typed]);
  const deleted = finishSave(startSave(dropped).model, [{ id: 'a', target: 'b', text: null }]);
  const restored = undoDelete(loadComments(deleted, { shown: [first, newer] }, oneFurther));

  expect(startSave(restored).saves).toEqual([[{ ...typed, target: 'b' }]]);
});

it('leaves no undo for a deletion the other window prevented', () => {
  const review = { kind: 'review' as const, id: 'r', text: 'First' };
  const dropped = dropComments({ ...nothing, comments: [review] }, [review]);

  const saved = finishSave(startSave(dropped).model, [
    { id: 'r', target: 'r', text: null, refused: true },
  ]);

  expect(saved.deletedComments).toEqual([]);
});
