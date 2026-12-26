import { layer } from '@effect/vitest';
import { Effect, Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing';
import { TestHost } from 'effect/ui/testing';

import { Found } from '../../core/review.ts';
import { matchList } from './matchList.ts';

const foundLine = (file: number, line: number): (typeof Found.Type)['lines'][number] => ({
  file,
  kind: 'unchanged',
  line,
  places: [
    [0, 0],
    [0, 0],
  ],
  count: 1,
  starts: [0],
  // A line that is cut at its start gets no colors, which need a browser.
  excerpt: ['…', 'text', ''],
});

const Messages = UiSchema.TaggedEnum({ Pressed: {} });

const List = Html.component({
  name: 'List',
  props: Schema.Struct({ lines: Found.fields.lines }),
  model: Schema.Struct({}),
  message: Messages,
}).make({
  init: () => ({}),
  update: { Pressed: (context) => context.model },
  view: (h) =>
    matchList(h, {
      files: [{ path: 'one.md' }, { path: 'two.md' }],
      lines: h.props.lines,
      at: 0,
      open: [0, 1],
      turned: () => Messages.Pressed(),
      picked: () => Messages.Pressed(),
    }),
});

layer(TestHost.layer(), { buildPerTest: true })('matchList focus', (it) => {
  it.effect('keeps the keyboard on its line when more matches come in above it', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(List, { lines: [foundLine(1, 9)] });
      const own = HtmlLocator.role('button', { name: 'Line 9, unchanged: …text' });

      yield* play.focus(own);
      play.root.setProps({ lines: [foundLine(1, 5), foundLine(1, 9)] });
      yield* play.expect(own).toBeFocused();
      play.root.setProps({ lines: [foundLine(0, 2), foundLine(1, 5), foundLine(1, 9)] });
      yield* play.expect(own).toBeFocused();
    }),
  );
});
