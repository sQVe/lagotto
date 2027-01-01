import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';
import { Locator } from 'effect/ui/testing';

import { loaded } from '../../../../tests/reviewStories.ts';
import type { NamePlaces } from '../../../core/review.ts';
import { ResizePanel } from '../../../kit/controls/resizer.ts';
import { DividePanes, PaneKeys } from '../../beside/paneKeys.ts';
import { ColorCode } from '../../DiffView/codeColors.ts';
import { DiffView } from '../../DiffView/DiffView.ts';
import { EnterBeside, EnterDrawn } from '../browser.ts';
import { ReviewMessage } from '../definition.ts';
import { FindName, ReadReview } from '../host.ts';
import { ReviewViewNoDeps } from '../ReviewView.ts';

const moved = ReviewMessage.MovedFocus();
const none = { total: 0, places: [] };
const excerpt = ['import { ', 'round', ' }'] as const;

/** Draws an answer with one definition and no uses, and checks what the page says about it. */
const expectWords = (
  answer: Partial<typeof NamePlaces.Type>,
  words: string,
  { last, since }: { readonly last?: number; readonly since?: number } = {},
) =>
  Effect.gen(function* () {
    const place = { file: 0, path: 'one.ts', line: 1, start: 9, end: 14, excerpt };

    const found = {
      name: 'round',
      definitions: { total: 1, places: [place] },
      uses: none,
      unknown: none,
      tooLong: 0,
      otherLanguages: 0,
      ...answer,
    };

    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    const shown = since === undefined ? loaded : { ...loaded, review: { ...loaded.review, since } };

    scene.resolve(ReadReview, shown).expectMount(ResizePanel({}));

    scene.childEmit(DiffView, {
      _tag: 'AskedName',
      at: { index: 0, side: 'right', line: 3, character: 9, ...(last !== undefined && { last }) },
      wentOn: false,
    });

    scene.resolve(EnterBeside, moved);
    scene.resolve(FindName, ReviewMessage.FoundName({ version: 0, by: 'name 0', found }));
    scene.resolve(EnterDrawn, moved);
    scene.expectMount(PaneKeys({})).expectMount(DividePanes({ share: 2 }));
    scene.expectMount(ColorCode({ path: 'one.ts', excerpt, from: 0 }));

    if (answer.passedIn) {
      scene.expectMount(ColorCode({ path: 'call.ts', excerpt, from: 0 }));
      scene.expect(Locator.text('Passed in')).toHaveCount(1);
      scene.expect(Locator.className('matchLine')).toHaveCount(2);
    }

    for (const { caller } of answer.callers?.places ?? []) {
      const old = since === undefined ? 'Already on main' : 'Already there';
      const label = `call.ts, line 9: ${caller?.name}, ${caller?.isNew === true ? 'New' : old}`;

      scene.expect(HtmlLocator.role('button', { name: label })).toHaveCount(1);
    }

    const inArea = Locator.inside(Locator.className('besideTop'));
    const status = HtmlLocator.role('status').pipe(inArea);

    scene.expect(status).toHaveText(words);
  });

it.effect('an import that leads nowhere says so, and not that its file defines the name', () =>
  expectWords(
    { from: '../lib/money.ts' },
    'Imported from ../lib/money.ts, where Lagotto finds no definition. Not used anywhere else.',
  ),
);

it.effect('a name that a file in another language may use is not called unused', () =>
  Effect.gen(function* () {
    yield* expectWords(
      { otherLanguages: 1 },
      'Does not cover 1 file in another language that may use it.',
    );

    yield* expectWords(
      { otherLanguages: 2, tooLong: 1 },
      'Does not cover 1 file over 1 MB with this name. Does not cover 2 files in other languages that may use it.',
    );
  }),
);

it.effect('explains where following a parameter stopped', () =>
  Effect.gen(function* () {
    for (const [stopped, text] of [
      [
        'forwarded',
        'Lagotto cannot tell which call supplied the value to the forwarding function.',
      ],
      ['parameter', 'Lagotto cannot follow this name past the function parameter.'],
      ['caller', 'Lagotto cannot tell which call passed this name in.'],
      ['value', 'Lagotto cannot follow it further than the line where it is passed in.'],
      [0, 'Lagotto found no calls to this function outside tests.'],
      [2, '2 places call this function, so Lagotto cannot tell which value was passed in.'],
    ] as const) {
      yield* expectWords({ stopped }, text + ' Not used anywhere else.');
    }
  }),
);

it.effect('draws one passing row below the definition', () =>
  expectWords(
    { passedIn: { total: 1, places: [{ path: 'call.ts', line: 9, start: 9, end: 14, excerpt }] } },
    'Not used anywhere else.',
  ),
);

it.effect('says first what uses a new name, when that says enough', () =>
  Effect.gen(function* () {
    for (const [only, text] of [
      ['tests', 'Only tests use this.'],
      ['nothing', 'Nothing uses this yet.'],
      ['new', 'Only new code uses this.'],
    ] as const) {
      yield* expectWords({ only }, text);
    }

    yield* expectWords({ lost: 'round' }, 'Lagotto cannot tell what else uses round.');

    yield* expectWords(
      { lost: 'Shop.sum', otherLanguages: 1 },
      'Lagotto cannot tell what else uses Shop.sum. Does not cover 1 file in another language that may use it.',
    );
  }),
);

it.effect('draws who leads to a name, and names the lines that it was asked from', () =>
  Effect.gen(function* () {
    const place = { file: 0, path: 'call.ts', line: 9, start: 9, end: 14, excerpt };

    const callers = {
      total: 2,
      places: [
        { ...place, caller: { name: 'fits', isNew: true } },
        { ...place, caller: { name: 'listGroups', isNew: false } },
      ],
    };

    const unused = 'Not used anywhere else.';

    yield* expectWords({ callers }, unused);
    yield* expectWords({ callers }, unused, { since: 1 });
    yield* expectWords({}, 'The function around lines 3 to 5. ' + unused, { last: 5 });
    yield* expectWords({}, 'The function around line 3. ' + unused, { last: 3 });
  }),
);

it.effect('the area is marked as loading until the answer comes, also when it has no places', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const loading = Locator.attr('data-loading', '');

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));

    scene.childEmit(DiffView, {
      _tag: 'AskedName',
      at: { index: 0, side: 'right', line: 3, character: 9 },
      wentOn: false,
    });

    scene.expectMount(PaneKeys({})).expectMount(DividePanes({ share: 2 }));
    scene.resolve(EnterBeside, moved);
    scene.expect(loading).toHaveCount(1);

    scene.resolve(
      FindName,
      ReviewMessage.FoundName({ version: 0, by: 'name 0', found: undefined }),
    );

    scene.resolve(EnterDrawn, moved);
    scene.expect(loading).toBeAbsent();
  }),
);
