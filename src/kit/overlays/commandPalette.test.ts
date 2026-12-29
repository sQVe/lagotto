import { layer } from '@effect/vitest';
import { Effect, Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing';
import { TestHost } from 'effect/ui/testing';
import { expect } from 'vitest';

import { icons } from '../icons/icons.ts';
import { commandPalette } from './commandPalette.ts';

const Events = UiSchema.TaggedEnum({ Went: { to: Schema.String } });
const Messages = UiSchema.TaggedEnum({ Picked: { name: Schema.String }, Ignored: {} });

const Places = Html.component({
  name: 'Places',
  props: Schema.Struct({ opening: Schema.Int }),
  model: Schema.Struct({}),
  message: Messages,
  events: Events,
}).make({
  init: () => ({}),
  update: {
    Picked: (context, { name }) => context.emit(Events.Went({ to: name })),
    Ignored: (context) => context.model,
  },
  view: (h) =>
    commandPalette(h, {
      label: 'Places',
      searches: 'Go to place',
      nothing: 'Nothing',
      open: true,
      drawn: true,
      opening: h.props.opening,
      query: '',
      groups: [
        {
          name: 'All',
          commands: ['first', 'second'].map((name) => ({
            label: name,
            icon: icons.branch,
            message: Messages.Picked({ name }),
          })),
        },
      ],
      inColumn: false,
      typed: () => Messages.Ignored(),
      closed: Messages.Ignored(),
      back: undefined,
    }),
});

layer(TestHost.layer(), { buildPerTest: true })('commandPalette', (it) => {
  it.effect('starts at the first row again when it opens before it faded out', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Places, { opening: 1 });
      const search = HtmlLocator.role('combobox', { name: 'Go to place' });

      yield* play.keydown(search, 'ArrowDown');
      play.root.setProps({ opening: 2 });
      yield* play.keydown(search, 'Enter');

      expect(play.root.emitted).toEqual([{ _tag: 'Went', to: 'first' }]);
    }),
  );
});
