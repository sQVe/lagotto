import { layer } from '@effect/vitest';
import { Effect, Layer } from 'effect';
import { HtmlLocator, HtmlPlay, TestAnimationFrames } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { expect } from 'vitest';

import { commands, hotkey } from '../commands.ts';
import { CommandMenu } from './CommandMenu.ts';

const kindNames = ['Code', 'Tests', 'Docs', 'Config', 'Assets', 'Generated'];

const props = {
  grouping: 'folder' as const,
  layout: 'automatic' as const,
  drawn: 'unified' as const,
  oneFile: false,
  wrap: true,
  hideWhitespace: true,
  rendered: true,
  kinds: kindNames.map((name) => ({ name, count: 1, picked: false })),
  filtering: true,
  viewed: false,
  shown: null,
  view: null,
  deleted: false,
  copyable: false,
  waiting: [],
  moving: [],
  clearable: 1,
  returnable: 1,
  deletable: 3,
  undo: '1 comment deleted',
  redo: '',
  movedDiff: false,
  comparable: true,
  files: [{ path: 'src/ui/button.ts', status: 'M' }],
  order: [0],
  listed: [0],
  selected: 0,
  alone: undefined,
  recent: [],
  unchanged: [],
  related: [],
  base: 'origin/main',
  bases: undefined,
  basesProblem: undefined,
  askedBases: 0,
  used: 0,
  picksFolders: false,
  fileFolds: { open: true, closed: true },
  folderFolds: { open: true, closed: true },
};

const search = HtmlLocator.role('combobox');
const options = HtmlLocator.role('option');
const names = Locator.className('paletteName');
const [{ ctrl = false, meta = false } = {}] = hotkey(commands.menu, undefined);
const shortcut = { ctrl, meta };

const openMenu = Effect.gen(function* () {
  const play = yield* HtmlPlay.make(CommandMenu, props);

  yield* play.press('k', shortcut);

  return play;
});

const listFor = Effect.fn('listFor')(function* (query: string) {
  const play = yield* openMenu;

  yield* play.type(search, query);

  return Locator.all(play.root.container, names).map(Locator.textOf);
});

/** Opens the menu, or the list behind one of its rows, for a file that also has a preview. */
const openList = Effect.fn('openList')(function* (list?: string) {
  const play = yield* HtmlPlay.make(CommandMenu, { ...props, view: 'source' });

  yield* play.press('k', shortcut);

  if (list !== undefined) {
    yield* play.click(HtmlLocator.role('option', { name: new RegExp('^' + list, 'u') }));
  }

  const namesFor = Effect.fn('namesFor')(function* (query: string) {
    yield* play.type(search, query);

    return Locator.all(play.root.container, names).map(Locator.textOf);
  });

  return { play, namesFor };
});

/** Every command, because each name has one of these letters. */
const everyName = Effect.gen(function* () {
  const { namesFor } = yield* openList();
  const found = yield* Effect.forEach(['a', 'e', 'i', 'o', 'u'], namesFor);

  return [...new Set(found.flat())];
});

/** Written by someone who had not seen the synonyms. */
const phrases: readonly (readonly [string, readonly string[]])[] = [
  ['inline diff', ['Diff layout: Unified']],
  ['split view', ['Diff layout: Side by side']],
  ['word wrap', ['Wrap long lines']],
  ['preferences', ['Settings']],
  ['keybindings', ['Hotkeys…']],
  ['quick open', ['Go to file…']],
  ['zoom in', ['Text size']],
  ['color scheme', ['Syntax theme']],
  ['indent size', ['Tab width']],
  ['typeface', ['Font']],
  ['fold all', ['Collapse all files', 'Collapse all folders']],
  ['unfold all', ['Expand all files', 'Expand all folders']],
  ['grep', ['Search text in changes']],
  ['ignore spaces', ['Hide whitespace changes']],
  ['sidbar', ['Show or hide sidebar']],
  ['stop horizontal scrolling on code', ['Wrap long lines']],
  ['code is too small to read', ['Text size']],
  ['too many formatting only diffs', ['Hide whitespace changes']],
  ['show raw markdown instead of preview', ['Show previews by default']],
  ['close the left file panel', ['Show or hide sidebar']],
  ['jump to the next hunk', ['Next change']],
  ['go back to previous diff hunk', ['Previous change']],
  ['mark this file as done', ['Mark file as viewed']],
  ['read this one first', ['Add to queue']],
  ['postpone this file', ['Move to end of queue']],
  ['skip the remaining files', ['Clear the rest']],
  ['restore the unread files', ['Put back files not read']],
  ['check off the lines i read', ['Mark change or selected lines as viewed']],
  ['visual line', ['Select lines']],
  ['show only unit test files', ['Filter by kind: Tests']],
  ['only show documentation changes', ['Filter by kind: Docs']],
  ['filter to yaml and json configs', ['Filter by kind: Config']],
  ['only show images and fonts', ['Filter by kind: Assets']],
  ['sort tree by directory structure', ['Group files by folder']],
  ['organize files by file type', ['Group files by kind']],
  ['focus on just the current file', ['Show only this file', 'One file at a time']],
  ['review files one by one', ['One file at a time']],
  ['leave out snapshot files using globs', ['Hide files']],
  ['let window width pick diff layout', ['Diff layout: Automatic']],
  ['move to the next changed file', ['Next file']],
  ['remove all my feedback', ['Delete all comments']],
  ['clear the comments', ['Delete all comments']],
  ['bring back the deleted comment', ['Undo']],
  ['copy the current branch', ['Copy branch name']],
  ['refresh the review', ['Load changes']],
  ['switch sytax highlighting colors', ['Syntax theme']],
];

layer(Layer.merge(TestHost.layer(), TestAnimationFrames.layer))('CommandMenu words', (it) => {
  it.effect('puts the right command first for most phrases, and in the first three for all', () =>
    Effect.gen(function* () {
      const answers = yield* Effect.forEach(phrases, ([phrase, wanted]) =>
        Effect.map(listFor(phrase), (list) => ({
          phrase,
          list: list.slice(0, 3),
          place: list.findIndex((name) => wanted.includes(name)),
        })),
      );

      const notFirst = answers.filter(({ place }) => place !== 0);
      const late = answers.filter(({ place }) => place < 0 || place > 2);

      expect(late).toEqual([]);
      expect(notFirst.length).toBeLessThanOrEqual(3);
    }),
  );

  it.effect.each([
    ['wrap', ['Wrap long lines']],
    ['WRAP long', ['Wrap long lines']],
    ['kind: docs', ['Filter by kind: Docs']],
  ] as const)(
    'leaves out what shares only a word with the name that was typed: %s',
    ([query, expected]) =>
      Effect.gen(function* () {
        expect(yield* listFor(query)).toEqual(expected);
      }),
  );

  it.effect.each([
    ['comment', 'Comment on change or selected lines'],
    ['comment on file', 'Comment on file'],
    ['comment on whole review', 'Comment on whole review'],
    ['undo delete', 'Undo'],
    ['undo clear', 'Undo'],
    ['restore cleared', 'Undo'],
    ['undo delete comment', 'Undo'],
    ['prefrences', 'Settings'],
    ['preferrences', 'Settings'],
    ['prefarences', 'Settings'],
    ['lockfiles', 'Filter by kind: Generated'],
    ['side by side', 'Diff layout: Side by side'],
    ['change theme', 'Syntax theme'],
    ['do not wrap', 'Wrap long lines'],
    ['splt', 'Diff layout: Side by side'],
    ['source', 'Filter by kind: Code'],
    ['current file', 'Current file…'],
    ['review queue', 'Review queue…'],
    ['filter and group', 'Filter and group files…'],
    ['diff view', 'Diff view…'],
  ] as const)('puts first what %s means', ([query, expected]) =>
    Effect.gen(function* () {
      expect((yield* listFor(query))[0]).toBe(expected);
    }),
  );

  it.effect.each([
    'all comments',
    'comments',
    'list all comments',
    'start over',
    'empty queue',
    'remove from review',
    'remote comments',
    'discard changes',
    'deleted comments',
  ])('deletes no comments at Enter for %s', (query) =>
    Effect.gen(function* () {
      expect((yield* listFor(query))[0]).not.toBe('Delete all comments');
    }),
  );

  it.effect.each([
    'delete',
    'del',
    'delete comment',
    'clear all comments',
    'remove all notes',
    'discard feedback',
    'erase notes',
    'wipe comments',
  ])('deletes all comments at Enter for %s', (query) =>
    Effect.gen(function* () {
      expect((yield* listFor(query))[0]).toBe('Delete all comments');
    }),
  );

  it.effect('forgives no typing error in a short word, or two in a long one', () =>
    Effect.gen(function* () {
      expect(yield* listFor('zoxm')).toEqual([]);
      expect(yield* listFor('prafarences')).toEqual([]);
    }),
  );

  it.effect('goes by names alone when only small words were typed', () =>
    Effect.gen(function* () {
      expect(yield* listFor('the')).toEqual([
        'Compare with another branch…',
        'Clear the rest',
        'Syntax theme',
      ]);

      expect(yield* listFor('to be')).toEqual([]);
    }),
  );

  it.effect('says so when no word fits', () =>
    Effect.gen(function* () {
      const play = yield* openMenu;

      yield* play.type(search, 'approve pull request');
      yield* play.expect(options).toHaveCount(0);
      yield* play.expect(Locator.text('No matching commands.')).toExist();
    }),
  );

  it.effect('finds a setting only by typing, and asks for it', () =>
    Effect.gen(function* () {
      const play = yield* openMenu;
      const textSize = HtmlLocator.role('option', { name: /^Text size/u });

      yield* play.expect(textSize).toBeAbsent();
      yield* play.type(search, 'zoom');
      yield* play.expect(textSize).toHaveText('Text sizeSettings');
      yield* play.keydown(search, 'Enter');

      expect(play.root.emitted).toEqual([
        { _tag: 'PickedSettings', page: 'appearance', setting: 'textSize' },
      ]);

      yield* play.expect(search).toBeAbsent();
    }),
  );

  it.effect.each([
    [false, 'done', 'Mark file as viewed'],
    [true, 'unread', 'Mark file as not viewed'],
  ] as const)(
    'marks a file only the way that was asked, when viewed is %s',
    ([viewed, word, name]) =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(CommandMenu, { ...props, viewed });
        const other = yield* HtmlPlay.make(CommandMenu, { ...props, viewed: !viewed });
        const marks = HtmlLocator.role('option', { name: /^Mark file as/u });

        yield* play.press('k', shortcut);
        yield* play.type(search, word);
        yield* play.expect(marks).toHaveText(name + 'M');
        yield* other.press('k', shortcut);
        yield* other.type(search, word);
        yield* other.expect(marks).toBeAbsent();
      }),
  );

  it.effect.each([
    ['clear filter', 'Show all files'],
    ['show only this file', 'Show only this file'],
  ] as const)('dims what %s asks for when it would do nothing', ([query, name]) =>
    Effect.gen(function* () {
      const idle = { ...props, filtering: false, alone: props.selected };
      const play = yield* HtmlPlay.make(CommandMenu, idle);
      const row = HtmlLocator.role('option', { name });

      yield* play.press('k', shortcut);
      yield* play.expect(row).toBeAbsent();
      yield* play.type(search, query);

      const [first] = Locator.all(play.root.container, names).map(Locator.textOf);

      expect(first).toBe(name);
      yield* play.expect(row).toHaveAttribute('aria-disabled', 'true');
      yield* play.keydown(search, 'Enter');
      expect(play.root.emitted).toEqual([]);
    }),
  );

  it.effect('shows the key of a command that only has a hotkey', () =>
    Effect.gen(function* () {
      const play = yield* openMenu;
      const nextChange = HtmlLocator.role('option', { name: /^Next change/u });

      yield* play.expect(nextChange).toBeAbsent();
      yield* play.type(search, 'next hunk');
      yield* play.expect(nextChange).toHaveText('Next changeJ');
      yield* play.keydown(search, 'Enter');
      expect(play.root.emitted).toEqual([{ _tag: 'PickedHotkey', id: 'nextChange' }]);
      yield* play.expect(search).toBeAbsent();
    }),
  );

  it.effect('finds choices and hotkeys by other words in their own lists', () =>
    Effect.gen(function* () {
      const play = yield* openMenu;

      yield* play.click(HtmlLocator.role('option', { name: /^Diff view…/u }));
      yield* play.type(search, 'inline');
      yield* play.expect(options).toHaveText('Diff layout: Unified');
      yield* play.type(search, '');
      yield* play.keydown(search, 'Backspace');
      yield* play.click(HtmlLocator.role('option', { name: /^Hotkeys…/u }));
      yield* play.type(search, 'snippet');
      yield* play.expect(options).toHaveCount(1);
      yield* play.expect(names).toHaveText('Copy selection');
    }),
  );

  it.effect.each(['Current file…', 'Review queue…', 'Filter and group files…', 'Diff view…'])(
    'puts every command first by its name in the list behind %s',
    (list) =>
      Effect.gen(function* () {
        const { namesFor } = yield* openList(list);

        const answers = yield* Effect.forEach(yield* everyName, (name) =>
          Effect.map(namesFor(name.replace('…', '')), ([first]) => ({ name, first })),
        );

        expect(answers.length).toBeGreaterThan(60);
        expect(answers.filter(({ name, first }) => first !== name)).toEqual([]);
      }),
  );

  it.effect.each([
    ['space', ['Mark change or selected lines as viewed']],
    ['backspace', ['Go back in diff']],
    ['spacebar', ['Mark change or selected lines as viewed']],
    ['ctrl+k', ['Search commands']],
    ['control-k', ['Search commands']],
    ['ctrl shift b', ['Show or hide sidebar']],
    ['z z', ['Center change']],
    ['hide whitespace', []],
    ['tab width', []],
  ] as const)('finds only hotkeys in their list, also by their keys: %s', ([query, expected]) =>
    Effect.gen(function* () {
      const { namesFor } = yield* openList('Hotkeys…');

      expect(yield* namesFor(query)).toEqual(expected);
    }),
  );

  it.effect('puts every hotkey first by its name in their list', () =>
    Effect.gen(function* () {
      const { namesFor } = yield* openList('Hotkeys…');
      const listed = yield* namesFor('');

      const firsts = yield* Effect.forEach(listed, (name) =>
        Effect.map(namesFor(name), ([first]) => first),
      );

      expect(listed.length).toBeGreaterThan(20);
      expect(firsts).toEqual(listed);
    }),
  );

  it.effect('does not take the start of a word for a modifier key', () =>
    Effect.gen(function* () {
      const { namesFor } = yield* openList('Hotkeys…');

      expect((yield* namesFor('sh'))[0]).toMatch(/^Show/u);
    }),
  );

  it.effect('puts the hotkey with just the typed key first', () =>
    Effect.gen(function* () {
      const { namesFor } = yield* openList('Hotkeys…');

      expect((yield* namesFor('k')).slice(0, 2)).toEqual(['Previous change', 'Search commands']);
    }),
  );

  it.effect('runs the command that was named, not a row of the open list', () =>
    Effect.gen(function* () {
      const { play } = yield* openList('Current file…');

      yield* play.type(search, 'add to queue');
      yield* play.keydown(search, 'Enter');
      expect(play.root.emitted).toEqual([{ _tag: 'PickedReview' }]);
    }),
  );

  it.effect.each([
    ['Current file…', 'copy file name'],
    ['Current file…', 'empty queue'],
    ['Review queue…', 'empty queue'],
    ['Hotkeys…', 'empty queue'],
  ] as const)('runs nothing in the list behind %s when only some words fit: %s', ([list, query]) =>
    Effect.gen(function* () {
      const { play } = yield* openList(list);

      yield* play.type(search, query);
      yield* play.expect(options).toHaveCount(0);
      yield* play.keydown(search, 'Enter');
      yield* play.expectIgnored();
    }),
  );

  it.effect.each([
    ['delete', 'Delete all comments'],
    ['all comments', 'Delete all comments'],
    ['done', 'Mark file as viewed'],
    ['checked lines', 'Mark change or selected lines as viewed'],
    ['dismiss', 'Clear the rest'],
  ] as const)('asks another list for the whole name, where %s finds %s', ([query, name]) =>
    Effect.gen(function* () {
      const { namesFor } = yield* openList('Diff view…');

      expect(yield* listFor(query)).toContain(name);
      expect(yield* namesFor(query)).not.toContain(name);
      expect((yield* namesFor(name))[0]).toBe(name);
    }),
  );

  it.effect.each([
    ['Current file…', 'review', 'Review queue…'],
    ['Review queue…', 'queue', 'Add to queue'],
    ['Filter and group files…', 'clear', 'Show all files'],
    ['Filter and group files…', 'mark', 'Filter by kind: Docs'],
    ['Diff view…', 'zoom', 'Text size'],
  ] as const)('puts first what fits best in the list behind %s: %s', ([list, query, expected]) =>
    Effect.gen(function* () {
      const { namesFor } = yield* openList(list);

      expect((yield* namesFor(query))[0]).toBe(expected);
    }),
  );
});
