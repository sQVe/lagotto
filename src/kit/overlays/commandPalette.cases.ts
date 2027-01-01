import type { Example } from '@sqve/stomme-ui-library';
import { viewExamplesOf } from '@sqve/stomme-ui-library/effect-ui';
import { Schema } from 'effect';

import { button } from '../controls/button.ts';
import { undoNotice } from '../controls/undoNotice.ts';
import { icons } from '../icons/icons.ts';
import { commandPalette, mostRows } from './commandPalette.ts';
import type { PaletteGroup } from './commandPalette.ts';

type Row = Omit<PaletteGroup<null>['commands'][number], 'message'>;

interface Shown {
  readonly groups: readonly { readonly name: string; readonly commands: readonly Row[] }[];
  readonly query?: string;
  readonly inColumn?: boolean;
  /** Says it below the list. */
  readonly said?: string;
}

const State = Schema.Struct({ open: Schema.Boolean, query: Schema.String, said: Schema.String });

const draw = viewExamplesOf('CommandPalette', State);

const marksIn = (text: string, query: string) => {
  const start = text.toLowerCase().indexOf(query.toLowerCase());
  const length = start === -1 ? 0 : query.length;

  return Array.from({ length }, (_, index) => start + index);
};

const example = (
  state: string,
  shows: string,
  { groups, query: first = '', inColumn = false, said: firstSaid = '' }: Shown,
): Example => ({
  ...draw(state, { open: false, query: first, said: firstSaid }, shows, (h, now, change) => {
    const { open, query, said } = now;
    const closed = change({ ...now, open: false });
    const settled = change({ ...now, said: '' });

    const given = groups
      .map(({ name, commands }) => ({
        name,
        commands: commands
          .filter(({ label }) => label.toLowerCase().includes(query.toLowerCase()))
          .map((command) =>
            Object.assign({}, command, {
              marks: {
                name: marksIn(command.name ?? command.label, query),
                note: marksIn(command.note ?? '', query),
              },
              message: closed,
            }),
          ),
      }))
      .filter((group) => group.commands.length > 0);

    const notice = said === '' ? null : undoNotice(h, said, { undo: settled, close: settled });

    return h.div.children(
      button(h, 'main', change({ ...now, open: true })).children('Open the palette'),
      commandPalette(h, {
        label: 'Commands',
        searches: 'Search commands',
        nothing: 'No commands match.',
        open,
        drawn: true,
        query,
        groups: given,
        inColumn,
        typed: (typed) => change({ ...now, query: typed }),
        closed,
        back: undefined,
        notice,
      }),
    );
  }),
  opens: { click: 'role=button[name="Open the palette"]' },
});

const commands = [
  {
    name: 'File',
    commands: [
      { label: 'Mark as viewed', icon: icons.check, keys: ['M'] },
      { label: 'Open in editor', icon: icons.external, disabled: true },
    ],
  },
  {
    name: 'View',
    commands: [
      { label: 'Side by side', icon: icons.columns, current: true },
      { label: 'Compare with…', icon: icons.branch, detail: 'main', opens: true },
    ],
  },
];

const longBranch = 'feat/customer-notification-preferences-with-a-name-that-never-seems-to-end';

const branches = [
  {
    name: 'Recent',
    commands: [
      {
        label: 'feat/filter-files',
        icon: icons.branch,
        mark: 'Changed since you were here',
        count: { icon: icons.comments, number: 3, says: '3 comments' },
        aside: '12 files left',
        detail: '2 h',
      },
      {
        label: longBranch,
        name: longBranch,
        note: 'notification-service',
        keepsNote: true,
        icon: icons.branch,
        count: { icon: icons.comments, number: 128, says: '128 comments' },
        aside: '',
        detail: '14 min',
      },
    ],
  },
];

const files = [
  {
    name: '',
    commands: [
      {
        label: 'src/app/main.ts',
        name: 'main.ts',
        note: 'src/app',
        icon: icons.file,
      },
      {
        label: 'src/domain/index.ts',
        name: 'index.ts',
        note: 'src/domain',
        icon: icons.file,
      },
    ],
  },
];

const hidden = 20;

const many = [
  {
    name: 'Files',
    commands: Array.from({ length: mostRows + hidden }, (_, index) => ({
      label: `file${index + 1}.ts`,
      icon: icons.file,
    })),
  },
];

export const examples: readonly Example[] = [
  example(
    'standard',
    'The first row is marked. A hotkey, “Current” or an arrow stands at the end, and the row that cannot be used is pale.',
    { groups: commands },
  ),
  example('column', 'The names of the groups stand beside their rows, in a column of their own.', {
    groups: commands,
    inColumn: true,
  }),
  example('found', 'The letters that typing found are bold, in the name and in the folder.', {
    groups: files,
    query: 'mai',
  }),
  example('nothing', 'One quiet line in place of the list, and no hint about Enter.', {
    groups: commands,
    query: 'zebra',
  }),
  example(
    'crowded',
    'The long name ends in dots, and its note stays whole. A dot marks what changed. The counts and times are in line.',
    { groups: branches },
  ),
  example('many', `The list scrolls. A line below it says that ${hidden} more are left out.`, {
    groups: many,
  }),
  example('notice', 'What just happened, below the list, with Undo and Close at the end.', {
    groups: branches,
    said: 'Removed lagotto. Its folder and comments are untouched.',
  }),
];
