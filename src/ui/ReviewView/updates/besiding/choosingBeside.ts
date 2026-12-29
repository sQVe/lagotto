import type { View } from 'effect/ui';
import { Command } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { HtmlCommand } from 'effect/ui/html';

import { lastOf, showBeside } from '../../../beside/beside.ts';
import type { BesideKind } from '../../../beside/beside.ts';
import { besideMenu, besideRows } from '../../../beside/menu.ts';
import { EnterBeside } from '../../browser.ts';
import { ReviewDefinition, ReviewMessage } from '../../definition.ts';
import type { Message, Ready } from '../../definition.ts';
import { searchesAfter } from '../../sending.ts';
import { showAgain } from '../naming.ts';
import { readShown } from '../openingUnchanged.ts';
import { PressPastMenu, ReadBesideLetter } from './besideLetters.ts';
import { showComments } from './besiding.ts';

type Shown = Pick<Ready, 'beside' | 'names' | 'text'>;

/** The last name that the reader asked about, with its answer. */
const lastNamed = ({ beside, names }: Pick<Shown, 'beside' | 'names'>) => {
  const place = lastOf(beside, 'names');

  return place?.kind === 'names' ? names.find(({ by }) => by === place.by) : undefined;
};

const isOffered = (model: Shown, kind: BesideKind) => {
  if (kind === 'names') {
    return lastNamed(model)?.at !== undefined;
  }

  if (kind === 'search') {
    return model.text !== '';
  }

  return kind === 'comments' || lastOf(model.beside, kind) !== undefined;
};

const offeredIn = (model: Shown) =>
  besideRows.map(({ kind }) => kind).filter((kind) => isOffered(model, kind));

export const drawBesideMenu = (h: Html.H<Message>, model: Ready): View.Node<Message> =>
  besideMenu(h, {
    open: model.besideMenu,
    offered: offeredIn(model),
    closed: ReviewMessage.ClosedBesideMenu(),
    picked: (kind) => ReviewMessage.PickedBeside({ kind }),
  });

const closeMenu = (model: Ready): Ready => ({ ...model, besideMenu: false });

/** Run this wherever the review with its open list goes away. */
export const stopReading = Command.interrupt(ReadBesideLetter);

/** A load can take away what the open list offers, so the list closes for it. */
export const closeForLoad = (
  { besideMenu: isOpen }: Pick<Ready, 'besideMenu'>,
  next: Ready,
): readonly [Ready, readonly (typeof stopReading)[]] =>
  isOpen ? [closeMenu(next), [stopReading]] : [next, []];

/** Opens the short list of what can be beside the diff, and shows what is chosen there. */
export const choosingBesideUpdates = {
  RequestedBesideMenu: ReviewDefinition.update('RequestedBesideMenu', (context) =>
    context
      .set(context.model)
      .run(HtmlCommand.waitForPaint(() => ReviewMessage.PressedBesideMenu())),
  ),
  PressedBesideMenu: ReviewDefinition.update('PressedBesideMenu', (context) => {
    const { model } = context;

    if (model.state !== 'ready' || model.besideMenu) {
      return model;
    }

    const offered = offeredIn(model);

    return context.set({ ...model, besideMenu: true }).run(ReadBesideLetter.make({ offered }));
  }),
  ClosedBesideMenu: ReviewDefinition.update('ClosedBesideMenu', (context) =>
    context.model.state === 'ready'
      ? context.set(closeMenu(context.model)).run(stopReading)
      : context.model,
  ),
  PressedPastBesideMenu: ReviewDefinition.update('PressedPastBesideMenu', (context, { key }) =>
    context.model.state === 'ready'
      ? context.set(closeMenu(context.model)).run(stopReading, PressPastMenu.make({ key }))
      : context.model,
  ),
  PickedBeside: ReviewDefinition.update('PickedBeside', (context, { kind }) => {
    const { model } = context;

    if (model.state !== 'ready' || !isOffered(model, kind)) {
      return model;
    }

    const closed = closeMenu(model);

    if (kind === 'comments') {
      return context.set(showComments(closed)).run(stopReading, EnterBeside.make({}));
    }

    const named = kind === 'names' ? lastNamed(model) : undefined;

    if (named?.at) {
      const [next, asks] = showAgain(closed, named.at, named);

      return context.set(next).run(stopReading, ...asks);
    }

    const place = kind === 'search' ? { kind } : lastOf(model.beside, kind);

    if (!place) {
      return model;
    }

    const next = { ...closed, beside: showBeside(model.beside, place) };

    return context
      .set(next)
      .run(stopReading, ...searchesAfter(model, next), ...readShown(next), EnterBeside.make({}));
  }),
};
