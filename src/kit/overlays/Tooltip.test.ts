import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import { Tooltip, TooltipMessage, WaitForRest } from './Tooltip.ts';

const anchor = { x: 0, y: 0, width: 20, height: 20 };
const filter = { name: 'Filter by kind', detail: 'All kinds', keys: [], anchor };
const view = { name: 'Search files', keys: ['Ctrl', 'P'], anchor };

it.effect('waits for the pointer to rest before it shows a tip', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(Tooltip, {});

    story.send(TooltipMessage.PointedAt({ tip: filter }));
    expect(story.model.shown).toBeNull();
    story.resolve(WaitForRest, TooltipMessage.CompletedRest());
    expect(story.model.shown).toEqual(filter);
  }),
);

it.effect('waits again for the next tip, also straight after another', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(Tooltip, {});

    story
      .send(TooltipMessage.PointedAt({ tip: filter }))
      .resolve(WaitForRest, TooltipMessage.CompletedRest());

    story.send(TooltipMessage.PointedAt({ tip: view }));
    expect(story.model.shown).toBeNull();
    story.resolve(WaitForRest, TooltipMessage.CompletedRest());
    expect(story.model.shown).toEqual(view);
  }),
);

it.effect('leaving before the pointer has rested shows nothing', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(Tooltip, {});

    story
      .send(TooltipMessage.PointedAt({ tip: filter }))
      .send(TooltipMessage.PointedAt({ tip: null }));

    story.expectExact();
    expect(story.model).toEqual({ waiting: null, shown: null });
  }),
);

it.effect('says what the element says now, also while it waits, but shows nothing by itself', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(Tooltip, {});
    const one = { ...filter, detail: 'One kind' };
    const two = { ...filter, detail: 'Two kinds' };

    story.send(TooltipMessage.Reworded({ tip: one }));
    expect(story.model).toEqual({ waiting: null, shown: null });

    story
      .send(TooltipMessage.PointedAt({ tip: filter }))
      .send(TooltipMessage.Reworded({ tip: one }))
      .resolve(WaitForRest, TooltipMessage.CompletedRest());

    expect(story.model.shown).toEqual(one);
    story.send(TooltipMessage.Reworded({ tip: two }));
    expect(story.model).toEqual({ waiting: null, shown: two });
  }),
);

it.effect('a press or a key hides the tip and the next one waits again', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(Tooltip, {});

    story.send(TooltipMessage.FocusedByKey({ tip: filter }));
    expect(story.model.shown).toEqual(filter);
    story.send(TooltipMessage.Dismissed());
    expect(story.model.shown).toBeNull();
    story.send(TooltipMessage.PointedAt({ tip: view }));
    expect(story.model.shown).toBeNull();
    story.resolve(WaitForRest, TooltipMessage.CompletedRest());
  }),
);
