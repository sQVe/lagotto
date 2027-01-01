import type { Example } from '@sqve/stomme-ui-library';
import { examplesOf } from '@sqve/stomme-ui-library/effect-ui';
import { HtmlLocator } from 'effect/ui/html/testing';

import { icons } from '../icons/icons.ts';
import { FileTree } from './FileTree.ts';
import type { Action, Props } from './model.ts';

type Given = typeof Props.Type;

const file = (path: string, status = 'M', label = 'Modified'): Given['files'][number] => ({
  path,
  status,
  label,
  group: 'Code',
  kind: { A: 'new', D: 'deleted' }[status] ?? 'change',
  additions: 12,
  deletions: 3,
});

const files = [
  file('src/app/main.ts'),
  file('src/app/start.ts', 'A', 'Added'),
  file('src/core/review.ts', 'R', 'Renamed'),
  file('src/core/legacy.ts', 'D', 'Deleted'),
  file('README.md'),
];

const usual: Given = {
  files,
  moves: 0,
  open: true,
  grouped: false,
  filtering: false,
  // The tree draws only the files in a section.
  sections: [{ name: 'Files', files: [...files.keys()], flat: false, folded: false }],
  outside: undefined,
  viewed: [],
  changed: [],
  queue: [],
  cleared: [],
  commented: [],
  actions: [],
  parts: [],
  hideWhitespace: false,
  exposed: [],
  updated: [],
  outdated: [],
  selection: [],
  selected: 0,
  fold: { closed: false, sequence: 0 },
};

const actions: readonly Action[] = [
  {
    section: 'Queue',
    row: { icon: icons.unreview, name: 'Move back to Files' },
    drop: { label: 'Queue', icon: icons.review, sorted: true },
  },
  {
    section: 'Files',
    heading: { icon: 'toDone', name: 'Clear the rest', detail: '2 files, marked as not read' },
    row: { icon: icons.review, name: 'Add to queue' },
    drop: { label: 'Files', icon: icons.undo, sorted: false },
  },
  {
    section: 'Done',
    heading: { icon: 'putBack', name: 'Put back files not read', detail: '1 file, back to Files' },
    row: { icon: icons.undo, name: 'Put back in Files' },
    drop: { label: 'Not read', icon: icons.unread, sorted: false },
  },
];

const draw = examplesOf(FileTree);

// The props never change, so a click marks a file only in its own example.
const example = (state: string, shows: string, given: Partial<Given> = {}): Example => ({
  ...draw(
    state,
    { ...usual, ...given },
    shows,
    HtmlLocator.role('navigation', { name: 'Changed files' }),
  ),
  width: 'narrow',
});

export const examples: readonly Example[] = [
  example(
    'standard',
    'The current file is filled. A letter says what is new, renamed or deleted, and a modified file has none.',
  ),
  example(
    'progress',
    'A viewed file is pale with a check. One viewed in part says how many lines are left. One that changed since has an icon.',
    { viewed: [1], parts: [{ index: 2, left: 4 }], changed: [3] },
  ),
  example('news', 'A dot marks the updated file, and a speech bubble the one with comments.', {
    updated: [1],
    commented: [2],
  }),
  example('selected', 'Three files are filled as one selection.', { selection: [0, 1, 2] }),
  example(
    'sections',
    'Each list has a heading with its number of files. Queue and Done show names without folders.',
    {
      sections: [
        { name: 'Queue', files: [2], flat: true, folded: false },
        { name: 'Files', files: [0, 1], flat: false, folded: false },
        { name: 'Done', files: [3, 4], flat: true, folded: false, note: '1 viewed, 1 not read' },
      ],
      queue: [{ index: 2, off: false }],
      viewed: [3],
      cleared: [{ index: 4, changed: false }],
      actions,
    },
  ),
  {
    ...example('long', 'The long names shorten with dots. What is left to view stays whole.', {
      files: [
        file(
          'src/features/notifications/settings/emailNotificationPreferencesForReturningCustomers.ts',
        ),
        file(
          'src/features/notifications/settings/emailNotificationPreferencesForReturningCustomers.test.ts',
          'A',
          'Added',
        ),
      ],
      sections: [{ name: 'Files', files: [0, 1], flat: false, folded: false }],
      parts: [{ index: 1, left: 128 }],
    }),
    widths: [180, 280],
  },
];
