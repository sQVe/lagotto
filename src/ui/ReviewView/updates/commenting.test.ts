import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';
import { Locator } from 'effect/ui/testing';

import { loaded } from '../../../../tests/reviewStories.ts';
import { ResizePanel } from '../../../kit/controls/resizer.ts';
import { DiffView } from '../../DiffView/DiffView.ts';
import { FocusDiff, WaitForDeleted } from '../browser.ts';
import { ReviewMessage } from '../definition.ts';
import { ReadReview, SaveComments } from '../host.ts';
import { ReviewViewNoDeps } from '../ReviewView.ts';

const comment = {
  id: 'a',
  index: 0,
  text: 'Why?',
  lines: { old: [], new: [[3, 3] as const] },
  under: 'new' as const,
};

const saveComment = (text: string) => SaveComments.make({ comments: [{ ...comment, text }] });

it.effect('saves a comment, and says when that fails', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const message = 'Could not save your comment.';

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.childEmit(DiffView, { _tag: 'ChangedComment', comment });
    scene.expectExact(saveComment('Why?'));

    scene.resolve(SaveComments, ReviewMessage.FailedComments({ comments: [comment], message }));

    scene.expect(HtmlLocator.role('alert')).toHaveText(message);

    scene.childEmit(DiffView, { _tag: 'ChangedComment', comment: { ...comment, text: 'Why so?' } });
    scene.expectExact(saveComment('Why so?'));
    scene.resolve(SaveComments, ReviewMessage.SavedComments());
    scene.expect(HtmlLocator.role('alert')).toBeAbsent();
  }),
);

it.effect('brings a deleted comment back and saves it again', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene.resolve(
      ReadReview,
      ReviewMessage.LoadedReview({ ...loaded, comments: { shown: [comment] } }),
    );

    scene.expectMount(ResizePanel({}));
    scene.childEmit(DiffView, { _tag: 'DroppedComment', comment });
    scene.expectExact(saveComment(''), WaitForDeleted.make({}));
    scene.resolve(SaveComments, ReviewMessage.SavedComments());
    scene.expect(Locator.text('Comment deleted.')).toExist();

    scene.click(HtmlLocator.role('button', { name: 'Undo' }));
    scene.expectExact(WaitForDeleted.make({}), saveComment('Why?'), FocusDiff);
    scene.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    scene.resolve(WaitForDeleted, ReviewMessage.PassedDeleted());
    scene.resolve(SaveComments, ReviewMessage.SavedComments());
    scene.expect(HtmlLocator.role('button', { name: 'Undo' })).toBeAbsent();
  }),
);
