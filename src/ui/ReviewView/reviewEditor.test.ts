import { ChangeSet } from '@codemirror/state';
import { afterEach, expect, test, vi } from 'vitest';

import type { Box } from '../DiffView/comments/box.ts';
import { ReviewMessage } from './definition.ts';
import type { Message } from './definition.ts';
import { reviewEditors } from './reviewEditor.ts';

interface Field {
  readonly type: (text: string) => void;
  readonly remove: () => void;
  readonly close: () => void;
  readonly attach: () => () => Promise<void>;
}

const fields: Field[] = [];

vi.mock(import('../DiffView/comments/box.ts'), () => ({
  commentBox: (_, use) => {
    let pending: Promise<void> | undefined;
    const close = vi.fn<() => void>();

    fields.push({
      type: (text) => {
        use.type(text, ChangeSet.empty(0));
      },
      remove: use.remove,
      close,
      attach() {
        const copy = Promise.withResolvers<undefined>();
        pending = copy.promise;

        return async () => {
          pending = undefined;
          use.type('attached', ChangeSet.empty(0));
          use.attached();
          copy.resolve(undefined);
          await copy.promise;
        };
      },
    });

    return {
      element: { remove: () => {} },
      field: { focus: () => {}, close, hasFocus: () => false },
      attaching: () => pending,
    } as unknown as Box;
  },
}));

afterEach(() => {
  fields.length = 0;
  vi.unstubAllGlobals();
});

const open = () => {
  vi.stubGlobal('reportError', (error: unknown) => {
    throw error;
  });

  const send = vi.fn<(message: Message) => void>();

  const editors = reviewEditors({
    send,
    saveKey: () => 'enter',
    afterPress: (action) => {
      action();
    },
    attachments: () => {
      throw new Error('Unexpected request');
    },
  });

  const holder = { append: () => {}, contains: () => true } as unknown as HTMLElement;

  const show = () => {
    editors.follow(holder, 'one', 'first');
  };

  const hide = () => {
    editors.follow(null, undefined, '');
  };

  show();

  return { show, hide, send, editors };
};

test('closing the pane finishes an edit and releases its field', () => {
  const { hide, send } = open();
  fields[0]?.type('changed');
  hide();

  expect(send).toHaveBeenCalledWith(
    ReviewMessage.ChangedComment({
      before: 'first',
      comment: { kind: 'review', id: 'one', text: 'changed' },
    }),
  );

  expect(fields[0]?.close).toHaveBeenCalledOnce();
});

test('closing the pane waits for the attachment and saves it', async () => {
  const { hide, send } = open();
  const finish = fields[0]?.attach();
  hide();
  expect(fields[0]?.close).not.toHaveBeenCalled();
  await finish?.();

  expect(send).toHaveBeenCalledWith(
    ReviewMessage.ChangedComment({
      before: 'first',
      comment: { kind: 'review', id: 'one', text: 'attached' },
    }),
  );

  expect(fields[0]?.close).toHaveBeenCalledOnce();
});

test('undo reopens the same id without letting an old attachment close the new field', async () => {
  const { hide, show, send, editors } = open();
  const finish = fields[0]?.attach();
  fields[0]?.remove();
  hide();
  show();
  await finish?.();
  show();
  expect(fields).toHaveLength(2);

  expect(send).not.toHaveBeenCalledWith(
    ReviewMessage.ChangedComment({
      before: 'first',
      comment: { kind: 'review', id: 'one', text: 'attached' },
    }),
  );

  expect(fields[0]?.close).toHaveBeenCalledOnce();
  expect(fields[1]?.close).not.toHaveBeenCalled();
  fields[1]?.type('restored');

  expect(send).toHaveBeenLastCalledWith(
    ReviewMessage.ChangedComment({
      before: 'first',
      comment: { kind: 'review', id: 'one', text: 'restored' },
    }),
  );

  editors.stop();
});

test('the open box keeps its draft across loads and reports the text each edit started from', () => {
  const { editors, send } = open();
  const holder = { append: () => {}, contains: () => true } as unknown as HTMLElement;
  const comment = { kind: 'review' as const, id: 'one', text: 'first!' };

  editors.follow(holder, 'one', 'other');
  editors.follow(holder, 'one', 'newer');
  expect(fields).toHaveLength(1);
  fields[0]?.type('first!');
  expect(send).toHaveBeenLastCalledWith(ReviewMessage.ChangedComment({ comment, before: 'first' }));
  fields[0]?.type('first!!');

  expect(send).toHaveBeenLastCalledWith(
    ReviewMessage.ChangedComment({ comment: { ...comment, text: 'first!!' }, before: 'first!' }),
  );

  editors.stop();
});
