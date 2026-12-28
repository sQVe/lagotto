import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';
import { Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import {
  choices,
  loaded,
  marks,
  mixed,
  pressSpace,
  startWithFour,
} from '../../../../../tests/reviewStories.ts';
import { ResizePanel } from '../../../../kit/controls/resizer.ts';
import { FileFilter } from '../../../FileFilter.ts';
import { WaitForNotice } from '../../browser.ts';
import { ReviewMessage } from '../../definition.ts';
import { ReadReview, SaveChoices, SaveMarks } from '../../host.ts';
import { ReviewViewNoDeps } from '../../ReviewView.ts';

it.effect('Shift+J and Shift+K follow the files listed, in their order, and stop at the ends', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const heading = scene.expect(HtmlLocator.role('heading', { level: 2 }));

    const folders = ReviewMessage.LoadedReview({
      comments: { shown: [] },
      repositories: [],
      review: mixed,
      marks,
      choices: choices('folder'),
    });

    scene.resolve(ReadReview, folders).expectMount(ResizePanel({}));
    heading.toHaveText('docs/guide.md, Modified');
    scene.fireDocument('keydown', { key: 'K', shift: true });
    heading.toHaveText('docs/guide.md, Modified');
    scene.fireDocument('keydown', { key: 'J', shift: true });
    heading.toHaveText('src/a.test.ts, Modified');
    scene.fireDocument('keydown', { key: 'J', shift: true });
    scene.fireDocument('keydown', { key: 'J', shift: true });
    heading.toHaveText('src/a.ts, Modified');

    scene.childEmit(FileFilter, { _tag: 'TypedQuery', query: '.ts' });
    scene.fireDocument('keydown', { key: 'K', shift: true });
    scene.fireDocument('keydown', { key: 'K', shift: true });
    heading.toHaveText('src/a.test.ts, Modified');
  }),
);

it.effect('goes to a closed file without opening it', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(ReadReview, loaded).send(ReviewMessage.PressedNextChange());
    expect(story.model).toMatchObject({ act: 'step', target: 1, sequence: 1 });
    story.send(ReviewMessage.PressedPreviousChange());
    expect(story.model).toMatchObject({ act: 'step', target: -1, sequence: 2 });
    story.send(ReviewMessage.PressedNextFile());
    expect(story.model).toMatchObject({ selected: 1, act: 'leaveForFile', target: 1, sequence: 3 });
    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    expect(story.model).toMatchObject({ selected: 1, act: 'visit', target: 1, sequence: 4 });
  }),
);

it.effect('goes back over each file that Shift+J went to, and no further', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    story.send(ReviewMessage.PressedNextFile()).send(ReviewMessage.PressedNextFile());
    expect(story.model).toMatchObject({ selected: 2 });
    story.send(ReviewMessage.WentBackInDiff());
    expect(story.model).toMatchObject({ selected: 1, act: 'return' });
    story.send(ReviewMessage.WentBackInDiff());
    expect(story.model).toMatchObject({ selected: 0, act: 'return', beside: { back: [] } });
    story.send(ReviewMessage.PressedPreviousFile());
    expect(story.model).toMatchObject({ selected: 0, beside: { back: [] } });
  }),
);

it.effect('one step back undoes all of a held Shift+J', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();
    const held = ReviewMessage.HeldFileKey({ direction: 1 });

    story.send(ReviewMessage.PressedNextFile());
    story.send(ReviewMessage.PressedNextFile()).send(held);
    expect(story.model).toMatchObject({ selected: 3, act: 'visit' });
    story.send(ReviewMessage.WentBackInDiff());
    expect(story.model).toMatchObject({ selected: 1, act: 'return' });
    story.send(ReviewMessage.WentBackInDiff());
    expect(story.model).toMatchObject({ selected: 0, beside: { back: [] } });
  }),
);

it.effect('a held J that turns into Shift+J starts at the file it was in', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();
    const held = ReviewMessage.HeldFileKey({ direction: 1 });

    story.send(ReviewMessage.PressedNextFile()).send(ReviewMessage.PressedNextChange());
    story.send(held).send(held);
    expect(story.model).toMatchObject({ selected: 3 });
    story.send(ReviewMessage.WentBackInDiff());
    expect(story.model).toMatchObject({ selected: 1 });
  }),
);

it.effect('a letter with Shift does nothing when no command uses it', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));

    for (const key of ['V', 'E', 'R', 'P']) {
      scene.fireDocument('keydown', { key, shift: true }).expectIgnored();
    }

    scene.fireDocument('keydown', { key: 'p' }).expectIgnored();
  }),
);

it.effect('going to an end can be taken back, and half a page cannot', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    story.send(ReviewMessage.PressedHalf({ direction: 1 }));
    expect(story.model).toMatchObject({ act: 'half', target: 1, beside: { back: [] } });
    story.send(ReviewMessage.PressedEnd({ direction: 1 }));
    expect(story.model).toMatchObject({ act: 'leaveForEnd', target: 1 });
    story.send(ReviewMessage.WentBackInDiff());
    expect(story.model).toMatchObject({ act: 'return', selected: 0, beside: { back: [] } });
  }),
);

it.effect('centering a change asks the diff for it, and cannot be taken back', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    story.send(ReviewMessage.PressedCenter());
    expect(story.model).toMatchObject({ act: 'center', sequence: 1, beside: { back: [] } });
  }),
);

it.effect('Z is handled when nothing is being typed', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.fireDocument('keydown', { key: 'z' }).expectHandled();
    scene.fireDocument('keydown', { key: 'z' }).expectHandled();
    scene.fireDocument('keydown', { key: 'z', editable: true }).expectIgnored();
  }),
);

it.effect('J and K are handled when nothing is being typed', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.fireDocument('keydown', { key: 'j' }).expectHandled();
    scene.fireDocument('keydown', { key: 'k' }).expectHandled();
  }),
);

it.effect('a held key goes on while it moves through the review', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));

    const moving = [
      { key: 'j' },
      { key: 'k' },
      { key: 'J' },
      { key: 'J', shift: true },
      { key: 'K', shift: true },
      { key: 'n' },
      { key: 'N', shift: true },
      { key: 'd', ctrl: true },
      { key: 'u', ctrl: true },
    ];

    for (const press of moving) {
      scene.fireDocument('keydown', { ...press, repeat: true }).expectHandled();
    }

    for (const key of ['v', 'q', 'c', 'u', 'w', 'Backspace']) {
      scene.fireDocument('keydown', { key, repeat: true }).expectIgnored();
    }

    scene.fireDocument('keydown', { key: 'j', repeat: true, editable: true }).expectIgnored();
    scene.fireDocument('keydown', { key: 'z', ctrl: true, repeat: true }).expectIgnored();
  }),
);

it.effect('J is ignored while typing and while a dialog is open', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));

    for (const key of ['j', 'k', 'v']) {
      scene.fireDocument('keydown', { key, editable: true }).expectIgnored();
      scene.fireDocument('keydown', { key, modal: true }).expectIgnored();
      scene.fireDocument('keydown', { key, ctrl: true }).expectIgnored();
    }
  }),
);

it.effect('says the file and line of the change it reached', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story
      .resolve(ReadReview, loaded)
      .send(ReviewMessage.ReachedChange({ index: 0, line: 12, removed: false }));

    expect(story.model).toMatchObject({ reached: 'one.ts, line 12' });

    story.send(ReviewMessage.ReachedChange({ index: 0, line: 5, removed: true }));
    expect(story.model).toMatchObject({ reached: 'one.ts, removed line 5' });
    story.send(ReviewMessage.ReachedChange({ index: 1, line: 0, removed: false }));
    expect(story.model).toMatchObject({ reached: 'pnpm-lock.yaml' });
    story.send(ReviewMessage.ReachedChange({ index: 1, line: 0, removed: false }));
    expect(story.model).toMatchObject({ reached: 'pnpm-lock.yaml\u00A0' });
  }),
);

/** Files 0 and 1 are in the queue, and 2 and 3 in Files. */
const startInReview = Effect.fn('startInReview')(function* () {
  const story = yield* startWithFour();

  for (const index of [0, 1]) {
    story.send(ReviewMessage.ToggledReview({ index }));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [] }));
  }

  story.send(ReviewMessage.ClickedFile({ index: 1 }));

  return story;
});

const passNotice = (story: Effect.Success<ReturnType<typeof startInReview>>) => {
  story.resolve(WaitForNotice, ReviewMessage.CompletedNotice());
};

it.effect('with the letter keys off, the end of a list names the command to run again', () =>
  Effect.gen(function* () {
    const story = yield* startInReview();

    story.send(ReviewMessage.PickedChoices({ changes: { letters: false } }));
    story.resolve(SaveChoices, ReviewMessage.SavedChoices({ changes: { letters: false } }));
    story.send(ReviewMessage.PressedNextFile());
    expect(story.model).toMatchObject({ reached: 'End of queue. Run Next file again for Files.' });
    passNotice(story);
  }),
);

it.effect('Shift+J and Shift+K stop once between the queue and Files, and say so', () =>
  Effect.gen(function* () {
    const story = yield* startInReview();
    const next = ReviewMessage.PressedNextFile();
    const previous = ReviewMessage.PressedPreviousFile();

    story.send(next);

    expect(story.model).toMatchObject({
      selected: 1,
      reached: 'End of queue. Press Shift J again for Files.',
    });

    story.send(next);
    expect(story.model).toMatchObject({ selected: 2 });
    passNotice(story);

    story.send(previous);

    expect(story.model).toMatchObject({
      selected: 2,
      reached: 'Start of Files. Press Shift K again for Queue.',
    });

    story.send(previous);
    expect(story.model).toMatchObject({ selected: 1 });
    passNotice(story);
  }),
);

it.effect('a held Shift+J or Shift+K waits between the queue and Files for another press', () =>
  Effect.gen(function* () {
    const story = yield* startInReview();
    const next = ReviewMessage.HeldFileKey({ direction: 1 });
    const previous = ReviewMessage.HeldFileKey({ direction: -1 });

    story.send(ReviewMessage.ClickedFile({ index: 0 }));
    story.send(next);
    expect(story.model).toMatchObject({ selected: 1 });
    story.send(next).send(next).send(next);

    expect(story.model).toMatchObject({
      selected: 1,
      reached: 'End of queue. Press Shift J again for Files.',
    });

    story.send(ReviewMessage.PressedNextFile());
    expect(story.model).toMatchObject({ selected: 2 });
    passNotice(story);
    story.send(previous).send(previous);
    expect(story.model).toMatchObject({ selected: 2 });
    story.send(ReviewMessage.PressedPreviousFile());
    expect(story.model).toMatchObject({ selected: 1 });
    passNotice(story);
  }),
);

it.effect('Shift+J stops again after the message is gone, or after the reader went elsewhere', () =>
  Effect.gen(function* () {
    const story = yield* startInReview();
    const next = ReviewMessage.PressedNextFile();

    story.send(next);
    passNotice(story);
    expect(story.model).toMatchObject({ paused: undefined });
    story.send(next);
    expect(story.model).toMatchObject({ selected: 1 });
    story.send(ReviewMessage.PressedPreviousFile());
    expect(story.model).toMatchObject({ selected: 0 });
    story.send(next).send(next);
    expect(story.model).toMatchObject({ selected: 1 });
    passNotice(story);
  }),
);

it.effect('Shift+J does not promise Files when a search goes on in Done', () =>
  Effect.gen(function* () {
    const story = yield* startInReview();

    for (const index of [2, 3]) {
      story.send(ReviewMessage.ClickedFile({ index }));
      pressSpace(story, index);
    }

    story.send(ReviewMessage.TypedQuery({ query: 'ts' }));
    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    story.send(ReviewMessage.PressedNextFile());
    expect(story.model).toMatchObject({ selected: 2, paused: undefined });
  }),
);

it.effect('J and Space go on from the queue to Files without a stop', () =>
  Effect.gen(function* () {
    const story = yield* startInReview();

    story.send(ReviewMessage.PickedOnly({ index: 1 }));
    story.send(ReviewMessage.PassedChanges({ index: 1, direction: 1 }));
    expect(story.model).toMatchObject({ selected: 2 });
    story.send(ReviewMessage.ClickedFile({ index: 0 }));
    pressSpace(story, 0);
    pressSpace(story, 1);
    expect(story.model).toMatchObject({ selected: 2, paused: undefined });
  }),
);
