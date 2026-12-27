import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';
import { Locator } from 'effect/ui/testing';

import { loaded } from '../../../../tests/reviewStories.ts';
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

it.effect('an import that leads nowhere says so, and not that its file defines the name', () =>
  Effect.gen(function* () {
    const from = '../lib/money.ts';
    const place = { file: 0, path: 'one.ts', line: 1, start: 9, end: 14, excerpt };

    const found = {
      name: 'round',
      from,
      definitions: { total: 1, places: [place] },
      uses: none,
      unknown: none,
      tooLong: 0,
    };

    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));

    scene.childEmit(DiffView, {
      _tag: 'AskedName',
      at: { index: 0, side: 'right', line: 3, character: 9 },
      wentOn: false,
    });

    scene.resolve(EnterBeside, moved);
    scene.resolve(FindName, ReviewMessage.FoundName({ version: 0, by: 'name 0', found }));
    scene.resolve(EnterDrawn, moved);
    scene.expectMount(PaneKeys({})).expectMount(DividePanes({ share: 2 }));
    scene.expectMount(ColorCode({ path: 'one.ts', excerpt, from: 0 }));

    const inArea = Locator.inside(Locator.className('besideTop'));
    const status = HtmlLocator.role('status').pipe(inArea);

    scene
      .expect(status)
      .toHaveText(
        'Imported from ../lib/money.ts, where Lagotto finds no definition. Not used anywhere else.',
      );
  }),
);
