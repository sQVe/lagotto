import { Stream } from 'effect';
import { Subscription } from 'effect/ui';

import { showBeside, showLines } from '../../beside/beside.ts';
import type { Connections } from '../../reload/connections.ts';
import { EnterBeside, EnterDrawn } from '../browser.ts';
import { ReviewDefinition } from '../definition.ts';
import type { Ready, ReviewMessage } from '../definition.ts';
import { findRelated, FindUnchanged, OpenUnchanged } from '../host.ts';
import { formatUnchanged } from '../opening.ts';

type Current = Pick<Ready, 'related' | 'review' | 'selected' | 'version'>;

/** Reads the file that the area shows, when this version of the review has not opened it yet. */
export const readShown = ({
  beside: { open, place },
  unchanged,
  version,
}: Ready): readonly ReturnType<typeof OpenUnchanged.make>[] => {
  if (!open || place.kind !== 'unchanged') {
    return [];
  }

  // One that failed gets another try.
  const isRead = unchanged.some(
    (one) => one.path === place.path && one.version === version && one.file !== undefined,
  );

  return isRead ? [] : [OpenUnchanged.make({ version, path: place.path })];
};

const currentPath = ({ review, selected }: Pick<Current, 'review' | 'selected'>) =>
  review.files[selected]?.path;

/** What belongs to the current file, once that is known. */
export const belongingIn = ({
  related,
  ...model
}: Pick<Current, 'related' | 'review' | 'selected'>): readonly string[] =>
  related.path === currentPath(model) ? related.paths : [];

/** Finds what belongs to each file that the reader comes to. */
export const relatesOf = ({
  version,
  ...model
}: Omit<Current, 'related'>): Subscription.Subscription<typeof ReviewMessage.Type, Connections> => {
  const path = currentPath(model) ?? '';

  return Subscription.make('related', [version, path], () =>
    Stream.fromEffect(findRelated(version, path)),
  );
};

/** Finds files that the review leaves alone, and opens them beside the diff. */
export const openingUnchangedUpdates = {
  TypedFile: ReviewDefinition.update('TypedFile', (context, { query }) =>
    context.model.state === 'ready'
      ? context
          .set(context.model)
          .run(FindUnchanged.make({ version: context.model.version, query }))
      : context.model,
  ),
  FoundUnchanged: ReviewDefinition.update('FoundUnchanged', ({ model }, { version, paths }) =>
    model.state === 'ready' && model.version === version
      ? { ...model, foundUnchanged: paths }
      : model,
  ),
  FoundRelated: ReviewDefinition.update('FoundRelated', ({ model }, { version, path, paths }) =>
    model.state === 'ready' && model.version === version
      ? { ...model, related: { path, paths } }
      : model,
  ),
  PickedUnchanged: ReviewDefinition.update('PickedUnchanged', (context, { path, lines }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const beside = lines
      ? showLines(model.beside, path, { side: 'right', line: lines[0], to: lines[1] })
      : showBeside(model.beside, { kind: 'unchanged', path });

    const next = { ...model, beside };

    return context.set(next).run(...readShown(next), EnterBeside.make({}));
  }),
  OpenedUnchanged: ReviewDefinition.update(
    'OpenedUnchanged',
    (context, { version, path, file, problem = 'Cannot read this file.' }) => {
      const { model } = context;

      if (model.state !== 'ready' || model.version !== version) {
        return model;
      }

      const opened = file
        ? { version, path, file: formatUnchanged(file) }
        : { version, path, problem };

      const others = model.unchanged.filter((one) => one.path !== path && one.version === version);

      return context.set({ ...model, unchanged: [...others, opened] }).run(EnterDrawn.make({}));
    },
  ),
};
