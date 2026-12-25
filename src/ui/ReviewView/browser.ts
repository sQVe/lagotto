import { Effect, Schema } from 'effect';
import { Command } from 'effect/ui';

import { isUsable, readFonts } from '../../kit/style/codeStyle.ts';
import { selectedLine } from '../DiffView/selection/painted.ts';
import { controlOf, Setting } from '../settingsDialog/settingsDialog.ts';
import { ReviewMessage } from './definition.ts';

export const WaitForNotice = Command.make('WaitForNotice', { args: {}, mode: 'switch' }, () =>
  Effect.as(Effect.sleep('4 seconds'), ReviewMessage.CompletedNotice()),
);

const nextFrame = Effect.callback<number>((resume) => {
  const frame = requestAnimationFrame((time) => {
    resume(Effect.succeed(time));
  });

  return Effect.sync(() => {
    cancelAnimationFrame(frame);
  });
});

/**
 * Moves the focus out of the sidebar as it closes, because a hidden element cannot keep it. The
 * button that opens it again is only drawn after that.
 */
export const LeaveSidebar = Command.make('LeaveSidebar', { args: {} }, () =>
  Effect.suspend(() => {
    const isInside = Boolean(document.activeElement?.closest('.sidebar'));

    return Effect.map(nextFrame, () => {
      if (isInside) {
        document.querySelector<HTMLElement>('.sidebarButton')?.focus({ preventScroll: true });
      }

      return ReviewMessage.LeftSidebar();
    });
  }),
);

/** Lets the reader go on in the diff, once the closed dialog has given the focus back elsewhere. */
export const FocusDiff = Command.make('FocusDiff', { args: {} }, () =>
  Effect.map(nextFrame, () => {
    document.querySelector<HTMLElement>('.diff')?.focus({ preventScroll: true });

    return ReviewMessage.FocusedDiff();
  }),
);

/** Goes on in the diff when the button that was pressed is gone, because the focus went with it. */
export const KeepFocus = Command.make('KeepFocus', { args: {} }, () =>
  Effect.map(nextFrame, () => {
    if (document.activeElement === document.body) {
      document.querySelector<HTMLElement>('.diff')?.focus({ preventScroll: true });
    }

    return ReviewMessage.MovedFocus();
  }),
);

const focusFirst = (selector: string) => {
  const place = document.querySelector<HTMLElement>(selector);

  // The button that clears files can be focused too, so ask for a row.
  const row = place?.shadowRoot?.querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]');

  (row ?? place)?.focus();

  return ReviewMessage.MovedFocus();
};

export const FocusList = Command.make('FocusList', { args: {} }, () =>
  Effect.sync(() => focusFirst('.matchList [tabindex="0"], .fileTree > :first-child')),
);

export const FocusSearch = Command.make('FocusSearch', { args: {} }, () =>
  Effect.sync(() => focusFirst('.searchQuery')),
);

/** What the reader typed in the search field stays when they come from there. */
export const ReadSelected = Command.make('ReadSelected', { args: {} }, () =>
  Effect.map(nextFrame, () => {
    const fromField = document.activeElement?.matches('.searchQuery') === true;
    const selected = fromField ? '' : selectedLine();

    return ReviewMessage.PressedSearch({ again: false, selected, outside: true });
  }),
);

/** Goes to the search field, once the sidebar shows and the closed menu has let go of the focus. */
export const EnterSearch = Command.make('EnterSearch', { args: {} }, () =>
  Effect.map(nextFrame, () => {
    const moved = focusFirst('.searchQuery');

    document.querySelector<HTMLInputElement>('.searchQuery')?.select();

    return moved;
  }),
);

/**
 * Goes to a setting that was asked for, or from the button that put it back, which is gone then.
 * Settings takes the focus when it opens, so wait until it has.
 */
export const FocusSetting = Command.make(
  'FocusSetting',
  { args: { setting: Setting } },
  ({ setting }) => Effect.map(nextFrame, () => focusFirst('#' + controlOf(setting))),
);

export const CheckFont = Command.make(
  'CheckFont',
  { args: { font: Schema.String }, mode: 'switch' },
  ({ font }) => Effect.sync(() => ReviewMessage.CheckedFont({ lacksFont: !isUsable(font) })),
);

/** Wait for focus on the font field because the browser may ask for permission. */
export const ReadFonts = Command.make('ReadFonts', { args: {} }, () =>
  Effect.map(Effect.promise(readFonts), (fonts) => ReviewMessage.FoundFonts({ fonts })),
);
