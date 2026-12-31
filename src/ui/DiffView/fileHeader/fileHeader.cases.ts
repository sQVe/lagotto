import { builtExamplesOf } from '@sqve/stomme-ui-library';
import type { Example } from '@sqve/stomme-ui-library';

import { attachHeader } from './fileHeader.ts';

type Header = Parameters<typeof attachHeader>[0];
type Actions = Parameters<typeof attachHeader>[2];

const example = builtExamplesOf('FileHeader');
const file = { path: 'src/app/main.ts', label: 'Modified', additions: 12, deletions: 3 };

const longFile = {
  ...file,
  path: 'src/features/notifications/settings/emailNotificationPreferences.ts',
};

const usual: Actions = {
  failed: false,
  hidden: false,
  viewed: false,
  state: undefined,
  left: undefined,
  whitespace: undefined,
  hidesWhitespace: false,
  turnWhitespace: () => undefined,
  showSource: () => undefined,
};

const header = (shown: Header['file'], actions: Partial<Actions> = {}) => {
  const element = document.createElement('div');

  const draw = (current: Actions) => {
    const redraw = (changed: Partial<Actions>) => {
      draw({ ...current, ...changed });
      element.querySelector<HTMLElement>('.fileWhitespace')?.focus();
    };

    const hides = !current.hidesWhitespace;
    const whitespace = hides ? 'hidden' : 'shown';

    element.replaceChildren();

    attachHeader({ index: 0, file: shown }, element, {
      ...current,
      turnWhitespace: () => {
        redraw({ hidesWhitespace: hides, whitespace });
      },
      showSource: () => {
        redraw({ hidden: false });
      },
    });

    element.classList.add('libraryWhole');
  };

  draw({ ...usual, ...actions });

  return { element };
};

export const examples: readonly Example[] = [
  {
    ...example('standard', 'The folder is quieter than the name. The counts follow it.', () =>
      header(file),
    ),
    width: 'wide',
  },
  {
    ...example('renamed', 'A quiet note says what it was called.', () =>
      header({ ...file, label: 'Renamed', note: 'from start.ts' }),
    ),
    width: 'wide',
  },
  {
    ...example('partlyViewed', 'How many changed lines are left, at the right edge.', () =>
      header(file, { left: 4 }),
    ),
    width: 'wide',
  },
  {
    ...example('viewed', '“Viewed” at the right edge.', () => header(file, { viewed: true })),
    width: 'wide',
  },
  {
    ...example('outdated', '“Out of date” in orange.', () => header(file, { state: 'outdated' })),
    width: 'wide',
  },
  {
    ...example(
      'whitespace',
      'A crossed-out space bar after the rest. Press it to show the whitespace again.',
      () => header(file, { left: 4, whitespace: 'hidden', hidesWhitespace: true }),
    ),
    width: 'wide',
  },
  {
    ...example('failed', '“Preview unavailable” in orange.', () => header(file, { failed: true })),
    width: 'wide',
  },
  {
    ...example('narrow', 'The folder gives way first, so the name stays readable.', () =>
      header(longFile, { left: 4, whitespace: 'shown' }),
    ),
    width: 'narrow',
  },
  {
    ...example('crowded', 'More than fits. The labels give way before the name.', () =>
      header(
        { ...longFile, note: 'from preferences.ts' },
        { left: 4, whitespace: 'shown', state: 'outdated', hidden: true },
      ),
    ),
    width: 'narrow',
    widths: [280, 326, 420],
  },
];
