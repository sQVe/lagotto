import { it } from '@effect/vitest';
import { Effect, Schema } from 'effect';
import { Html } from 'effect/ui/html';
import { HtmlScene } from 'effect/ui/html/testing';
import { Locator } from 'effect/ui/testing';
import { expect } from 'vitest';

import { marks, review } from '../../../tests/reviewStories.ts';
import { closedSwitcher } from '../switcher.ts';
import { ReviewMessage } from './definition.ts';
import type { Ready } from './definition.ts';
import { drawHeading, drawOpening } from './drawing.ts';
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

const reading = { step: 'reading', view: 'newest', version: 1 } as const;
const pick = { repository: review.repository, branch: review.branch };

it.effect.each<[string, Ready['load'], string | undefined]>([
  [
    'a base that was picked',
    { ...reading, base: { ...pick, name: 'parent' } },
    'Comparing with parent…',
  ],
  ['the usual base', { ...reading, base: { ...pick, name: null } }, 'Comparing with main…'],
  ['newer changes', reading, undefined],
  [
    'a base that could not load',
    { ...reading, step: 'none', base: { ...pick, name: 'x' } },
    undefined,
  ],
])('says over the review what loads: %s', ([, load, said]) =>
  Effect.gen(function* () {
    const Opening = Html.component({
      name: 'Opening',
      model: Schema.Struct({}),
      message: ReviewMessage,
    }).make({
      init: () => ({}),
      update: ({ model }) => model,
      view: (h) =>
        h.div.children(
          drawOpening(h, {
            review: { ...review, base: 'old', defaultBase: 'main', files: [] },
            load,
            switcher: closedSwitcher,
          }),
        ),
    });

    const scene = yield* HtmlScene.make(Opening, {});
    const message = scene.query(Locator.className('openingName'));
    const dogs = said === undefined ? 0 : 1;

    expect(message && Locator.textOf(message)).toBe(said);
    expect(scene.all(Locator.className('sniffer'))).toHaveLength(dogs);
  }),
);
