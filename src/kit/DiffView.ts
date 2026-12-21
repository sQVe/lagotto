import { FileDiff, parsePatchFiles } from '@pierre/diffs';
import { Effect, Schema, Stream } from 'effect';
import { Mount } from 'effect/ui';
import { Html } from 'effect/ui/html';

const props = { patch: Schema.String };

const render = (node: HTMLElement, patch: string) => {
  const files = parsePatchFiles(patch)[0]?.files;
  const fileDiff = files?.length === 1 ? files[0] : undefined;

  if (!fileDiff || fileDiff.hunks.length === 0) {
    node.textContent = patch;

    return undefined;
  }

  const viewer = new FileDiff({
    diffStyle: 'split',
    theme: 'github-dark',
    disableFileHeader: true,
  });

  viewer.render({ fileDiff, containerWrapper: node });

  return viewer;
};

const display = Effect.fn('display')(function* (
  node: HTMLElement,
  patch: string,
  changes: Stream.Stream<{ readonly patch: string }>,
) {
  let viewer = render(node, patch);

  yield* Effect.addFinalizer(() => Effect.sync(() => viewer?.cleanUp()));

  yield* Stream.runForEach(changes, (next) =>
    Effect.sync(() => {
      viewer?.cleanUp();
      node.replaceChildren();
      node.scrollTop = 0;
      viewer = render(node, next.patch);
    }),
  );

  return yield* Effect.never;
});

export const RenderDiff = Mount.makeStream(
  'RenderDiff',
  { args: props },
  (node: HTMLElement, { patch }, changes) => Stream.fromEffect(display(node, patch, changes)),
);

export const DiffView = Html.component({
  name: 'DiffView',
  props: Schema.Struct(props),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: () => null,
  view: (h) => h.div.class('diff').onMount(RenderDiff(h.props)),
});
