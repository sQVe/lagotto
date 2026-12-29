import { Effect, Predicate, Schema } from 'effect';
import { Command } from 'effect/ui';

import { holdKeys } from '../../../../kit/keyboard/holdKeys.ts';
import { onMac } from '../../../../kit/keyboard/platform.ts';
import { PressAgain } from '../../../../kit/keyboard/pressAgain.ts';
import { focusedElement } from '../../../../kit/overlays/contextMenu.ts';
import { BesideKind } from '../../../beside/beside.ts';
import { besideRows } from '../../../beside/menu.ts';
import { commands, hotkeysPastMenu } from '../../../commands.ts';
import { ReviewMessage } from '../../definition.ts';
import type { Message } from '../../definition.ts';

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
