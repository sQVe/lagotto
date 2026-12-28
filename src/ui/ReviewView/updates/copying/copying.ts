import { Subscription } from 'effect/ui';

import { plural } from '../../../../kit/plural.ts';
import { actBeside, chosenComment, listComments } from '../../../beside/beside.ts';
import { oneCommentText, placeText } from '../../../beside/commentText.ts';
import { matchAt } from '../../../textSearch/textSearch.ts';
import { CopyPlace, keyPresses, ReadPlaceRow, WaitForNotice } from '../../browser.ts';
import { ReviewDefinition } from '../../definition.ts';
import type { PlaceToCopy, Ready, ReviewMessage } from '../../definition.ts';
import { ReadPlaces } from '../../host.ts';
import { placesOf } from '../../names/answers.ts';
import { tell } from '../../sending.ts';
import { shownName } from '../naming.ts';
import { placeAlone, placeOfMatch, placeOfName, placesIn } from './placesToCopy.ts';

type Place = typeof PlaceToCopy.Type;

type Read = (typeof ReviewMessage.Type & { readonly _tag: 'ReadPlaces' })['read'][number];

const matchToCopy = ({ found, at, review }: Ready, row: number | undefined): readonly Place[] => {
  const lines = found?.lines ?? [];
  const current = row ?? matchAt(lines, at)?.row ?? 0;

  return placeOfMatch(review.files, lines[current]);
};

const nameToCopy = (model: Ready, row: number | undefined): readonly Place[] => {
  const answer = shownName(model);

  if (answer?.state !== 'found') {
    return [];
  }

  const place = placesOf(answer)[row ?? answer.row ?? 0];

  return placeOfName(model.review.files, place, answer.at?.side ?? 'after');
};

/** What the row of a list stands for. Without a row, it is the one that the reader is at. */
const placeOfRow = (model: Ready, row: number | undefined) =>
  model.beside.place.kind === 'search' ? matchToCopy(model, row) : nameToCopy(model, row);

/** Reads the code of some places, or says that there are none. */
const readPlaces = (model: Ready, version: number, places: readonly Place[]) =>
  places.length > 0
    ? { model: { ...model, copying: 'places' as const }, run: ReadPlaces.make({ version, places }) }
    : {
        model: { ...model, copying: undefined, told: 'Nothing to copy here.' },
        run: WaitForNotice.make({}),
      };

/** One text for all places, and a name for what was copied. */
const describeCopies = ({ comments, review }: Ready, read: readonly Read[]) => {
  const copies = read.map(({ place, code }) => {
    const comment = comments.find(({ id }) => id === place.comment);
    const known = new Map([[place.comment ?? '', code]]);

    return comment
      ? oneCommentText(comment, { ...review, code: known })
      : placeText(place.covered, place, code);
  });

  const [first] = copies;
  const isOne = copies.length === 1 && first !== undefined;

  return {
    name: isOne ? first.name : plural(copies.length, 'place'),
    text: copies.map(({ text }) => text).join(''),
  };
};

/** The comment that the area is at, and what to read for it. */
const commentToCopy = (model: Ready) => {
  const comment = chosenComment(model.beside, listComments(model.comments, model.order));

  if (comment?.kind !== 'lines') {
    return { comment };
  }

  const file = model.review.files[comment.index];
  const { id, index, lines, under } = comment;

  // Code that changed since is in the comment itself.
  return file && !comment.was
    ? {
        comment,
        place: {
          index,
          path: file.path,
          status: file.status,
          comment: id,
          covered: { lines, under },
        },
      }
    : { comment };
};

/** Whether the area shows only why a file cannot be read, or that it is being read. */
const isUnread = ({ beside: { place }, unchanged }: Ready) =>
  place.kind === 'unchanged' &&
  unchanged.find(({ path }) => path === place.path)?.file === undefined;

/** Waits for the next key while the reader is told something. */
export const passingOf = ({
  told,
}: Pick<Ready, 'told'>): readonly Subscription.Subscription<typeof ReviewMessage.Type>[] =>
  told === undefined ? [] : [Subscription.make('told', told, () => keyPresses(told))];

/** Copies places with their code, or one comment. */
export const copyingUpdates = {
  PressedCopyPlace: ReviewDefinition.update('PressedCopyPlace', ({ model }) =>
    model.state === 'ready'
      ? {
          ...model,
          copying: 'diff',
          act: 'copyPlace',
          target: model.selected,
          sequence: model.sequence + 1,
        }
      : model,
  ),
  PressedCopyPlaceBeside: ReviewDefinition.update('PressedCopyPlaceBeside', (context) => {
    if (context.model.state !== 'ready') {
      return context.model;
    }

    const model: Ready = { ...context.model, copying: undefined };
    const { beside, review, version } = model;
    const { kind } = beside.place;

    if (isUnread(model)) {
      const next = readPlaces(model, version, []);

      return context.set(next.model).run(next.run);
    }

    if (kind === 'file' || kind === 'unchanged') {
      return { ...model, copying: 'beside', beside: actBeside(beside, 'copyPlace', 0) };
    }

    if (kind !== 'comments') {
      return context.set(model).run(ReadPlaceRow.make({}));
    }

    const { comment, place } = commentToCopy(model);

    if (!comment) {
      return context.set(tell(model, 'No comments to copy.')).run(WaitForNotice.make({}));
    }

    if (place) {
      const next = readPlaces(model, version, [place]);

      return context.set(next.model).run(next.run);
    }

    const copied = oneCommentText(comment, { ...review, code: new Map() });

    return context.set(model).run(CopyPlace.make(copied));
  }),
  AskedPlaceRow: ReviewDefinition.update('AskedPlaceRow', (context, { row }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const next = readPlaces(model, model.version, placeOfRow(model, row));

    return context.set(next.model).run(next.run);
  }),
  FoundPlaces: ReviewDefinition.update('FoundPlaces', (context, { version, places, by, path }) => {
    const { model } = context;

    if (model.state !== 'ready' || model.copying !== by) {
      return model;
    }

    const found =
      path === undefined
        ? placesIn(model.review.files, places)
        : places.map(({ covered }) => placeAlone(path, covered));

    const next = readPlaces(model, version, found);

    return context.set(next.model).run(next.run);
  }),
  ReadPlaces: ReviewDefinition.update('ReadPlaces', (context, { version, read }) => {
    const { model } = context;

    if (model.state !== 'ready' || model.copying !== 'places') {
      return model;
    }

    // The code is that of the lines before.
    if (model.version !== version) {
      return context.set({ ...model, copyFailed: true }).run(WaitForNotice.make({}));
    }

    return context.set(model).run(CopyPlace.make(describeCopies(model, read)));
  }),
  FailedPlaces: ReviewDefinition.update('FailedPlaces', (context) => {
    const { model } = context;

    return model.state === 'ready' && model.copying === 'places'
      ? context.set({ ...model, copyFailed: true }).run(WaitForNotice.make({}))
      : model;
  }),
  CopiedPlace: ReviewDefinition.update('CopiedPlace', (context, { name }) =>
    context.model.state === 'ready'
      ? context
          .set({ ...context.model, copyFailed: false, told: 'Copied ' + name })
          .run(WaitForNotice.make({}))
      : context.model,
  ),
  // The same key can have told the reader something else by now.
  PassedNotice: ReviewDefinition.update('PassedNotice', ({ model }, { told }) =>
    model.state === 'ready' && model.told === told ? { ...model, told: undefined } : model,
  ),
};
