import { Effect, Predicate, Schema } from 'effect';
import type { View } from 'effect/ui';
import { Command } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { HtmlCommand } from 'effect/ui/html';

import { holdKeys } from '../../../../kit/keyboard/holdKeys.ts';
import { onMac } from '../../../../kit/keyboard/platform.ts';
import { PressAgain } from '../../../../kit/keyboard/pressAgain.ts';
import { focusedElement } from '../../../../kit/overlays/contextMenu.ts';
import { BesideKind, lastOf, showBeside } from '../../../beside/beside.ts';
import { besideMenu, besideRows } from '../../../beside/menu.ts';
import { commands, hotkeysPastMenu } from '../../../commands.ts';
import { EnterBeside } from '../../browser.ts';
import { ReviewDefinition, ReviewMessage } from '../../definition.ts';
import type { Message, Ready } from '../../definition.ts';
import { searchesAfter } from '../../sending.ts';
import { showAgain } from '../naming.ts';
import { readShown } from '../openingUnchanged.ts';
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

const meaningOf = (letter: string, offered: readonly BesideKind[]) => {
  if (letter === commands.besideMenu.key) {
    return ReviewMessage.ClosedBesideMenu();
  }

  const row = besideRows.find(({ key, kind }) => key === letter && offered.includes(kind));

  return row && ReviewMessage.PickedBeside({ kind: row.kind });
};

/** About a second. */
const mostFrames = 60;

const afterMenu = (act: () => void, frames = mostFrames) => {
  requestAnimationFrame(() => {
    const isInMenu = document.activeElement?.closest('.besideMenu') != null;

    if (isInMenu && frames > 0) {
      afterMenu(act, frames - 1);
    } else {
      act();
    }
  });
};

/** Goes back to where the reader was once the menu is gone, unless they already went elsewhere. */
const goBackTo = (before: HTMLElement | undefined) => {
  afterMenu(() => {
    if (document.activeElement === document.body && before?.isConnected === true) {
      before.focus({ preventScroll: true });
    }
  });
};

const menuGone = Effect.callback<undefined>((resume) => {
  afterMenu(() => {
    resume(Effect.undefined);
  });
});

/** Presses a hotkey that the open menu kept from the page, once the reader is back there. */
export const PressPastMenu = Command.make(
  'PressPastMenu',
  { args: { key: Schema.String } },
  ({ key }) =>
    Effect.gen(function* () {
      yield* menuGone;
      yield* PressAgain.make({ key }).effect;

      return ReviewMessage.MovedFocus();
    }),
);

const pastMenu = hotkeysPastMenu((key) => key).map(({ message }) => message);
const keysPastMenu = new Set(pastMenu);

/** The hotkey for another list or field in this press, if any. */
const keyPastMenu = ({ key, ctrlKey, metaKey, shiftKey, altKey }: KeyboardEvent) => {
  const hasModifier = onMac ? metaKey && !ctrlKey : ctrlKey && !metaKey;
  const isPlain = !shiftKey && !altKey;
  const pressed = key.toLowerCase();

  return hasModifier && isPlain && keysPastMenu.has(pressed) ? pressed : undefined;
};

/** What has the focus in the area beside the diff. */
const focusedBeside = () =>
  document.activeElement?.closest('.beside') ? focusedElement() : undefined;

/**
 * Hears a letter wherever the focus is, because it can come before the menu is on screen. Runs for
 * as long as the menu is open, which has no button of its own that could take the focus back.
 */
export const ReadBesideLetter = Command.make(
  'ReadBesideLetter',
  { args: { offered: Schema.Array(BesideKind) }, mode: 'switch' },
  ({ offered }) =>
    Effect.suspend(() => {
      const ending = new AbortController();
      const before = focusedElement();

      const hear = Effect.callback<Message>((resume) => {
        const press = (event: KeyboardEvent) => {
          const past = keyPastMenu(event);

          if (past !== undefined) {
            event.preventDefault();
            event.stopImmediatePropagation();
            resume(Effect.succeed(ReviewMessage.PressedPastBesideMenu({ key: past })));

            return;
          }

          const isModified = event.ctrlKey || event.metaKey || event.altKey;
          const isLetter = event.key.length === 1 && event.key !== ' ';

          if (!isLetter || isModified) {
            return;
          }

          event.preventDefault();
          event.stopImmediatePropagation();

          const isPlain = !event.shiftKey && !event.repeat;
          const message = isPlain ? meaningOf(event.key.toLowerCase(), offered) : undefined;

          if (Predicate.isTagged(message, 'PickedBeside')) {
            holdKeys(focusedBeside);
          }

          if (message) {
            resume(Effect.succeed(message));
          }
        };

        // A letter that is turned off stops at the window, before this.
        document.addEventListener('keydown', press, { signal: ending.signal, capture: true });
      });

      const end = Effect.sync(() => {
        ending.abort();
        goBackTo(before);
      });

      return Effect.ensuring(hear, end);
    }),
);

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
