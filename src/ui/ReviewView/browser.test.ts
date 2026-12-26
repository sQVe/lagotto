import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { afterEach, expect, vi } from 'vitest';

import { menuFor } from '../../kit/overlays/contextMenu.ts';
import { ReadPointed } from './browser.ts';
import { ReviewMessage } from './definition.ts';

class FakeElement {
  readonly dataset: Readonly<Record<string, string | undefined>>;

  constructor(attributes: ReturnType<typeof menuFor>) {
    this.dataset = {
      menu: attributes['data-menu'],
      menuIndex: attributes['data-menu-index'],
    };
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

it.effect.each([
  { place: 'the file list', focused: menuFor('file', 1), opened: { index: 1 } },
  { place: 'the matches of a search', focused: menuFor('foundFile', 1), opened: { index: 1 } },
  { place: 'the diff', focused: menuFor('selection', 1), opened: {} },
])('reads which file has the focus in $place', ({ focused, opened }) =>
  Effect.gen(function* () {
    vi.stubGlobal('HTMLElement', FakeElement);
    vi.stubGlobal('document', { activeElement: new FakeElement(focused) });

    expect(yield* ReadPointed.make({}).effect).toEqual(ReviewMessage.OpenedBeside(opened));
  }),
);
