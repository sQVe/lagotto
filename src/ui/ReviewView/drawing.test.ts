import { it } from '@effect/vitest';
import { Effect, Schema } from 'effect';
import { Html } from 'effect/ui/html';
import { HtmlScene } from 'effect/ui/html/testing';
import { Locator } from 'effect/ui/testing';
import { expect } from 'vitest';

import { marks, review } from '../../../tests/reviewStories.ts';
import { ReviewMessage } from './definition.ts';
import { drawHeading } from './drawing.ts';
import { formatFiles } from './opening.ts';

const path = 'src/photo\u202Egnp.ts';

const files = [
  { path, status: 'M', first: 0, pages: [1], group: 'code', additions: 1, deletions: 0 },
] as const;

const Heading = Html.component({
  name: 'Heading',
  model: Schema.Struct({}),
  message: ReviewMessage,
}).make({
  init: () => ({}),
  update: ({ model }) => model,
  view: (h) =>
    h.div.children(
      drawHeading(h, {
        review: { ...review, files: formatFiles({ ...review, files }, marks) },
        selected: 0,
        listed: [0],
      }),
    ),
});

it.effect('the heading for screen readers has a sign for each hidden character', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(Heading, {});
    const heading = Locator.textOf(scene.get(Locator.className('detailHeading')));

    expect(heading).toContain('src/photo\uFFFDgnp.ts');
  }),
);
