import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import { WaitForDeleted } from '../../src/ui/ReviewView/browser.ts';
import { ReviewMessage } from '../../src/ui/ReviewView/definition.ts';
import { ReadReview, SaveComments, SaveMarks } from '../../src/ui/ReviewView/host.ts';
import { ReviewViewNoDeps } from '../../src/ui/ReviewView/ReviewView.ts';
import { loaded, mixed } from '../reviewStories.ts';

it.effect('undo and redo restore both ends of a random review', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    const shown = Array.from({ length: 20 }, (_, index) => ({
      kind: 'review' as const,
      id: String(index),
      text: 'Note ' + index,
    }));

    story.resolve(
      ReadReview,
      ReviewMessage.LoadedReview({
        ...loaded,
        review: {
          ...mixed,
          files: mixed.files.map((file) => Object.assign({}, file, { additions: 4 })),
        },
        comments: { shown },
      }),
    );

    const read = () => {
      const { model } = story;

      if (model.state !== 'ready') {
        throw new Error('Review did not open');
      }

      const { viewed, queue, cleared, parts, comments } = model;

      return {
        viewed: viewed.toSorted((one, other) => one - other),
        queue,
        cleared: cleared.toSorted((a, b) => a.index - b.index),
        parts: parts.toSorted((one, other) => one.index - other.index),
        comments,
      };
    };

    const send = (message: typeof ReviewMessage.Type) => {
      story.send(message);
      const { model } = story;

      if (model.state !== 'ready') {
        throw new Error('Review closed');
      }

      if (model.saves) {
        story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [] }));
      }

      if (model.savingComments) {
        story.resolve(SaveComments, ReviewMessage.SavedComments({ saved: [] }));
      }

      if (model.justDeleted) {
        story.resolve(WaitForDeleted, ReviewMessage.PassedDeleted());
      }
    };

    const first = read();
    const states = [first];
    let seed = 2698;

    const random = (limit: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;

      return Math.floor((seed / 4294967296) * limit);
    };

    for (let n = 0; n < 400; n++) {
      const index = random(3);

      const line = random(4) + 1;

      const actions = [
        ReviewMessage.MarkedLines({
          picked: [{ index, lines: { old: [], new: [[line, line]] } }],
          viewed: true,
          go: false,
        }),
        ReviewMessage.ToggledViewed({ index }),
        ReviewMessage.ToggledReview({ index }),
        ReviewMessage.PutOff({ index }),
        ReviewMessage.MovedFiles({ files: [index], to: 'review', before: random(3) }),
        ReviewMessage.PickedClear(),
        ReviewMessage.DroppedComment({
          comment: read().comments[random(20)] ?? { kind: 'review', id: 'empty', text: '' },
        }),
        ReviewMessage.PutBackCleared(),
      ];

      send(actions[random(actions.length)] ?? ReviewMessage.PickedClear());

      if (story.model.state === 'ready' && story.model.past.length === states.length) {
        states.push(read());
      }
    }

    const last = read();
    expect(last).not.toEqual(first);

    for (const expected of states.slice(0, -1).toReversed()) {
      send(ReviewMessage.PickedUndo());
      expect(read()).toEqual(expected);
    }

    expect(read()).toEqual(first);

    for (const expected of states.slice(1)) {
      send(ReviewMessage.PickedRedo());
      expect(read()).toEqual(expected);
    }

    expect(read()).toEqual(last);
  }),
);
