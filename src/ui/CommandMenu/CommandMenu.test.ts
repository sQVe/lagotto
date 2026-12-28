import { layer } from '@effect/vitest';
import { Effect, Layer } from 'effect';
import { TestClock } from 'effect/testing';
import type { Component } from 'effect/ui';
import { HtmlLocator, HtmlPlay, TestAnimationFrames } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { expect } from 'vitest';

import { IgnoreHeldEnter } from '../../kit/overlays/heldEnter.ts';
import { commands, hotkey } from '../commands.ts';
import { CommandMenu } from './CommandMenu.ts';

const props = {
  grouping: 'folder' as const,
  layout: 'automatic' as const,
  drawn: 'unified' as const,
  oneFile: false,
  wrap: true,
  hideWhitespace: true,
  rendered: true,
  kinds: [
    { name: 'Code', count: 2, picked: true },
    { name: 'Docs', count: 1, picked: false },
  ],
  filtering: true,
  viewed: false,
  shown: null,
  view: null,
  deleted: false,
  copyable: false,
  waiting: [],
  moving: [],
  clearable: 2,
  returnable: 0,
  deletable: 0,
  undo: '',
  redo: '',
  movedDiff: false,
  comparable: true,
  files: [
    { path: 'src/ui/button.ts', from: 'src/ui/press.ts', status: 'R' },
    { path: 'docs/guide.md', status: 'M' },
  ],
  order: [1, 0],
  listed: [1, 0],
  selected: 1,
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
const option = (name: RegExp) => HtmlLocator.role('option', { name });
const [{ ctrl = false, meta = false } = {}] = hotkey(commands.menu, undefined);
const shortcut = { ctrl, meta };

/** Opens the menu, and the list behind one of its rows. */
const openList = Effect.fn('openList')(function* (
  name: RegExp,
  given: Partial<Component.Props<typeof CommandMenu>> = {},
) {
  const play = yield* HtmlPlay.make(CommandMenu, { ...props, ...given });

  yield* play.press('k', shortcut);
  yield* play.click(option(name));

  return play;
});

const queueList = /^Review queue…/u;
const filterList = /^Filter and group files…/u;
const viewList = /^Diff view…/u;

layer(Layer.merge(TestHost.layer(), TestAnimationFrames.layer))('CommandMenu', (it) => {
  it.effect('gives way to the list of branches', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, props);

      yield* play.press('k', shortcut);
      yield* play.press('o', shortcut);
      expect(play.root.emitted).toEqual([{ _tag: 'PickedHotkey', id: 'branches' }]);
      yield* play.expect(search).toBeAbsent();
    }),
  );

  it.effect('closes after saving the Markdown default', () =>
    Effect.gen(function* () {
      const play = yield* openList(viewList);

      yield* play.click(option(/^Show previews by defaultOn, after reload/u));
      expect(play.root.emitted).toEqual([{ _tag: 'PickedRendered', rendered: false }]);
      yield* play.expect(search).toBeAbsent();
    }),
  );

  it.effect.each([
    [{ shown: 'part' }, 'Show the whole file', 'PickedWhole'],
    [{ shown: 'whole' }, 'Hide unchanged code', 'PickedWhole'],
    [{ view: 'rendered' }, 'Show source', 'PickedView'],
    [{ view: 'source' }, 'Show preview', 'PickedView'],
  ] as const)('shows the current file in another way', ([now, name, event]) =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, { ...props, ...now });

      yield* play.press('k', shortcut);
      yield* play.type(search, name);
      yield* play.keydown(search, 'Enter');
      expect(play.root.emitted).toEqual([{ _tag: event }]);
    }),
  );

  it.effect('says which layout is drawn, and picks another one by name', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, props);

      yield* play.press('k', shortcut);
      yield* play.click(option(viewList));

      yield* play
        .expect(option(/^Diff layout: Automatic/u))
        .toHaveText('Diff layout: AutomaticCurrentnow unified');

      yield* play.keydown(search, 'Backspace');
      yield* play.type(search, 'side by side');
      yield* play.keydown(search, 'Enter');
      expect(play.root.emitted).toEqual([{ _tag: 'PickedLayout', layout: 'split' }]);
      yield* play.expect(search).toBeAbsent();
    }),
  );

  it.effect('says whether long lines wrap, and changes it at once', () =>
    Effect.gen(function* () {
      const play = yield* openList(viewList);

      yield* play.click(option(/^Wrap long linesOn/u));
      expect(play.root.emitted).toEqual([{ _tag: 'PickedWrap', wrap: false }]);
      yield* play.expect(search).toBeAbsent();
      yield* play.press('k', shortcut);
      yield* play.type(search, 'wrap');
      yield* play.expect(options).toHaveCount(1);
    }),
  );

  it.effect('says whether each file shows alone, and changes it at once', () =>
    Effect.gen(function* () {
      const play = yield* openList(viewList);

      yield* play.click(option(/^One file at a timeOff/u));
      expect(play.root.emitted).toEqual([{ _tag: 'PickedOneFile', on: true }]);
      yield* play.expect(search).toBeAbsent();
    }),
  );

  it.effect('says whether whitespace changes hide, and changes it at once', () =>
    Effect.gen(function* () {
      const play = yield* openList(viewList);

      yield* play.click(option(/^Hide whitespace changesOn/u));
      expect(play.root.emitted).toEqual([{ _tag: 'PickedWhitespace', hide: false }]);
      yield* play.expect(search).toBeAbsent();
    }),
  );

  it.effect('finds a command by typing, runs it with Enter and starts empty next time', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, props);

      yield* play.press('k', shortcut);
      yield* play.type(search, 'kind docs');
      yield* play.expect(options).toHaveCount(1);
      yield* play.keydown(search, 'Enter');
      expect(play.root.emitted).toEqual([{ _tag: 'PickedKind', kind: 'Docs' }]);
      yield* play.expect(search).toBeAbsent();

      yield* play.press('k', shortcut);
      yield* play.expect(options).toHaveCount(9);
      yield* play.click(option(filterList));
      yield* play.click(option(/^Show all files/u));
      expect(play.root.emitted.at(-1)).toEqual({ _tag: 'PickedAll' });
    }),
  );

  it.effect('offers to show only the current file, unless it is alone already', () =>
    Effect.gen(function* () {
      const play = yield* openList(filterList);

      yield* play.click(option(/^Show only this file/u));
      expect(play.root.emitted).toEqual([{ _tag: 'PickedOnly' }]);

      const alone = yield* openList(filterList, { alone: props.selected });
      const only = alone.expect(option(/^Show only this file/u));

      yield* only.toHaveAttribute('aria-disabled', 'true');
      yield* alone.expect(option(/^Show all files/u)).toHaveCount(1);
    }),
  );

  it.effect('moves the current file in and out of the queue, and puts it off', () =>
    Effect.gen(function* () {
      const play = yield* openList(queueList);

      yield* play.expect(option(/^Move to end of queue/u)).toHaveAttribute('aria-disabled', 'true');
      yield* play.click(option(/^Add to queue/u));
      expect(play.root.emitted).toEqual([{ _tag: 'PickedReview' }]);

      const waiting = yield* openList(queueList, { waiting: [1, 0] });

      yield* waiting.expect(option(/^Move back to Files/u)).toHaveCount(1);
      yield* waiting.click(option(/^Move to end of queue/u));
      expect(waiting.root.emitted).toEqual([{ _tag: 'PickedPutOff' }]);

      const last = yield* openList(queueList, { waiting: [0, 1] });

      yield* last.expect(option(/^Move to end of queue/u)).toHaveAttribute('aria-disabled', 'true');
    }),
  );

  it.effect.each([
    ['in Files', [], 'Add 2 files to queue', 'Move to end of queueShiftQ'],
    ['partly in the queue', [0, 2], 'Add 2 files to queue', 'Move 1 file to end of queue'],
    ['in the queue', [0, 1, 2], 'Move 2 files back to Files', 'Move 2 files to end of queue'],
  ] as const)('says how many files %s it moves', ([, waiting, review, putOff]) =>
    Effect.gen(function* () {
      const play = yield* openList(queueList, { waiting: [...waiting], moving: [0, 1] });
      const off = option(/^Move (?:\d+ files? )?to end of queue/u);

      yield* play.expect(off).toHaveText(new RegExp('^' + putOff, 'u'));
      yield* play.click(option(new RegExp('^' + review, 'u')));
      expect(play.root.emitted).toEqual([{ _tag: 'PickedReview' }]);
    }),
  );

  it.effect('clears the rest while there is any, and offers undo only after that', () =>
    Effect.gen(function* () {
      const play = yield* openList(queueList);

      yield* play.expect(option(/^Undo/u)).toHaveCount(0);

      yield* play.click(option(/^Clear the rest/u));
      expect(play.root.emitted).toEqual([{ _tag: 'PickedClear' }]);

      const before = yield* openList(queueList);
      yield* before.type(search, 'restore cleared');
      yield* before.expect(option(/^Undo/u)).toHaveAttribute('aria-disabled', 'true');

      const cleared = yield* openList(queueList, { clearable: 0, undo: 'Cleared 1 file' });

      yield* cleared.expect(option(/^Clear the rest/u)).toHaveAttribute('aria-disabled', 'true');
      yield* cleared.type(search, 'restore cleared');
      yield* cleared.click(option(/^Undo/u));
      expect(cleared.root.emitted).toEqual([{ _tag: 'PickedHotkey', id: 'undo' }]);
    }),
  );

  it.effect('shows the comments, which have no hotkey of their own', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, props);

      yield* play.press('k', shortcut);
      yield* play.type(search, 'all comments');
      yield* play.click(option(/^Show comments/u));
      expect(play.root.emitted).toEqual([{ _tag: 'PickedComments' }]);
    }),
  );

  it.effect.each([
    [2, 'Delete all comments2 comments', [{ _tag: 'PickedDeleteComments' }]],
    [0, 'Delete all comments0 comments', []],
  ] as const)('deletes all comments only while there are any: %s', ([deletable, text, emitted]) =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, { ...props, deletable });
      const row = option(/^Delete all comments/u);

      yield* play.press('k', shortcut);
      yield* play.expect(row).toBeAbsent();
      yield* play.type(search, 'delete all comments');
      yield* play.expect(row).toHaveText(text);
      yield* play.keydown(search, 'Enter');
      expect(play.root.emitted).toEqual(emitted);
    }),
  );

  it.effect('opens a project where the reader can pick a folder, and only there', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, { ...props, picksFolders: true });

      yield* play.press('k', shortcut);
      yield* play.click(option(/^Open project…/u));
      expect(play.root.emitted).toEqual([{ _tag: 'PickedOpenProject' }]);

      const browser = yield* HtmlPlay.make(CommandMenu, props);

      yield* browser.press('k', shortcut);
      yield* browser.type(search, 'open project');
      yield* browser.expect(option(/^Open project…/u)).toBeAbsent();
    }),
  );

  it.effect('opens the settings of the project on screen', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, props);

      yield* play.press('k', shortcut);
      yield* play.type(search, 'project settings');
      yield* play.keydown(search, 'Enter');
      expect(play.root.emitted).toEqual([{ _tag: 'PickedSettings', page: 'projects' }]);
    }),
  );

  it.effect('copies the branch name', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, props);

      yield* play.press('k', shortcut);
      yield* play.type(search, 'copy branch');
      yield* play.click(option(/^Copy branch name/u));
      expect(play.root.emitted).toEqual([{ _tag: 'PickedBranch' }]);
      yield* play.expect(search).toBeAbsent();
    }),
  );

  it.effect('puts the files back that nobody read, while there are any', () =>
    Effect.gen(function* () {
      const play = yield* openList(queueList, { returnable: 2 });

      yield* play.click(option(/^Put back files not read/u));
      expect(play.root.emitted).toEqual([{ _tag: 'PickedPutBack' }]);
    }),
  );

  it.effect('closes and asks for Settings', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, props);

      yield* play.press('k', shortcut);
      yield* play.click(option(/^Settings/u));
      yield* play.expect(search).toBeAbsent();
      expect(play.root.emitted).toEqual([{ _tag: 'PickedSettings' }]);
    }),
  );

  it.effect('lists only commands, and files on their own page in the order of the file tree', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, props);

      yield* play.press('k', shortcut);
      yield* play.type(search, 'button');
      yield* play.expect(options).toHaveCount(0);
      yield* play.type(search, 'go to file');
      yield* play.keydown(search, 'Enter');
      yield* play.expect(HtmlLocator.role('dialog', { name: 'Go to file' })).toExist();

      yield* play
        .expect(HtmlLocator.role('group', { name: 'All files' }))
        .toHaveText('All filesguide.mddocsCurrentbutton.tssrc/ui');

      yield* play.keydown(search, 'Backspace');
      yield* play.expect(HtmlLocator.role('dialog', { name: 'Commands' })).toExist();
      expect(play.root.emitted).toEqual([]);
    }),
  );

  it.effect('finds a file by words from its path and opens it', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, props);

      yield* play.press('p', shortcut);
      yield* play.type(search, 'button src');
      yield* play.expect(options).toHaveCount(1);
      yield* play.keydown(search, 'Enter');
      expect(play.root.emitted.at(-1)).toEqual({ _tag: 'PickedFile', index: 0 });
      yield* play.expect(search).toBeAbsent();
    }),
  );

  it.effect('finds files that the review leaves alone below the changed ones', () =>
    Effect.gen(function* () {
      const unchanged = ['src/kit/button.css', 'src/kit/other.css'];
      const play = yield* HtmlPlay.make(CommandMenu, { ...props, unchanged });
      const group = HtmlLocator.role('group', { name: 'Not changed' });

      yield* play.press('p', shortcut);
      yield* play.expect(group).toBeAbsent();
      yield* play.type(search, 'button');
      expect(play.root.emitted).toEqual([{ _tag: 'TypedFile', query: 'button' }]);

      // An answer to what was typed before can hold paths that no longer match.
      yield* play.expect(options).toHaveCount(2);
      yield* play.expect(group).toHaveText('Not changedbutton.csssrc/kit');
      yield* play.click(option(/button\.css/u));

      expect(play.root.emitted.at(-1)).toEqual({
        _tag: 'PickedUnchanged',
        path: 'src/kit/button.css',
      });

      yield* play.expect(search).toBeAbsent();
    }),
  );

  it.effect(
    'finds those files again in another version, only while the reader looks for them',
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(CommandMenu, props);
        const asked = { _tag: 'TypedFile', query: 'button' };

        yield* play.press('p', shortcut);
        yield* play.type(search, 'button');
        play.root.setProps({ ...props, used: 1 });
        yield* play.expect(search).toHaveValue('button');
        expect(play.root.emitted).toEqual([asked, asked]);

        yield* play.press('p', shortcut);
        yield* play.expect(search).toBeAbsent();
        play.root.setProps({ ...props, used: 2 });
        yield* play.expect(search).toBeAbsent();
        expect(play.root.emitted).toEqual([asked, asked]);
      }),
  );

  it.effect('finds a file by some of its letters, marks them and goes to it', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, props);

      yield* play.press('p', shortcut);
      yield* play.type(search, 'uibtn');
      yield* play.expect(options).toHaveCount(1);
      yield* play.expect(option(/^button.ts/u)).toHaveText('button.tssrc/ui');
      yield* play.expect(Locator.tag('mark')).toHaveCount(5);
      yield* play.keydown(search, 'Enter');
      expect(play.root.emitted.at(-1)).toEqual({ _tag: 'PickedFile', index: 0 });
      yield* play.expect(search).toBeAbsent();
    }),
  );

  it.effect.each([
    ['', 'Deleted · Hidden', 1],
    ['', 'Untracked', 2],
    ['login', 'Current', 0],
    ['config', 'Deleted · Hidden', 1],
    ['config', 'Untracked', 2],
  ] as const)(
    'typing "%s" goes to the right one of two files with the same path: %s',
    ([query, said, index]) =>
      Effect.gen(function* () {
        const files = [
          { path: 'src/login.ts', status: 'M' },
          { path: 'src/config.ts', status: 'D' },
          { path: 'src/config.ts', status: '?' },
        ];

        const play = yield* HtmlPlay.make(CommandMenu, {
          ...props,
          files,
          order: [0, 1, 2],
          listed: [0, 2],
          selected: 0,
        });

        yield* play.press('p', shortcut);
        yield* play.expect(options).toHaveCount(3);
        yield* play.type(search, query);
        yield* play.click(option(new RegExp('src' + said + '$', 'u')));
        expect(play.root.emitted.at(-1)).toEqual({ _tag: 'PickedFile', index });
      }),
  );

  it.effect('no file is the current one while every file is hidden', () =>
    Effect.gen(function* () {
      const files = [{ path: 'a.ts', status: 'M' }];
      const none = { ...props, files, order: [0], listed: [], selected: 0, recent: [] };
      const play = yield* HtmlPlay.make(CommandMenu, none);

      yield* play.press('p', shortcut);
      yield* play.expect(option(/^a.ts/u)).toHaveText('a.tsHidden');
    }),
  );

  it.effect('goes back to the file last jumped from with Enter alone', () =>
    Effect.gen(function* () {
      const files = ['a.ts', 'b.ts', 'c.ts'].map((path) => ({ path, status: 'M' }));
      const order = [0, 1, 2];

      const play = yield* HtmlPlay.make(CommandMenu, {
        ...props,
        files,
        order,
        listed: [0, 1],
        selected: 0,
        recent: [2, 0],
      });

      yield* play.press('p', shortcut);

      yield* play
        .expect(HtmlLocator.role('group', { name: 'Recent' }))
        .toHaveText('Recentc.tsHidden');

      yield* play
        .expect(HtmlLocator.role('group', { name: 'All files' }))
        .toHaveText('All filesa.tsCurrentb.ts');

      yield* play.keydown(search, 'Enter');
      expect(play.root.emitted.at(-1)).toEqual({ _tag: 'PickedFile', index: 2 });
    }),
  );

  it.effect('switches between files and commands, and closes with the key that opened it', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, props);
      const dialog = (name: string) => play.expect(HtmlLocator.role('dialog', { name }));

      yield* play.press('p', shortcut);
      yield* dialog('Go to file').toExist();
      yield* play.press('k', shortcut);
      yield* dialog('Commands').toExist();
      yield* play.press('p', shortcut);
      yield* dialog('Go to file').toExist();
      yield* play.press('p', shortcut);
      yield* play.expect(search).toBeAbsent();
      yield* play.press('k', shortcut);
      yield* play.click(option(filterList));
      yield* play.press('p', shortcut);
      yield* dialog('Go to file').toExist();
    }),
  );

  it.effect('highlights the first row at once, so Enter runs it', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, props);

      yield* play.press('k', shortcut);
      yield* play.keydown(search, 'Enter');
      yield* play.expect(HtmlLocator.role('dialog', { name: 'Go to file' })).toExist();
    }),
  );

  // The tests run no mounts, so this only sees that each list has the one that ignores the repeats.
  it.effect.each([/^Go to file…/u, /^Current file…/u, queueList, filterList, viewList])(
    'ignores a held Enter in the list behind %s',
    (name) =>
      Effect.gen(function* () {
        const play = yield* openList(name);

        yield* play.expectMount(IgnoreHeldEnter({}));
      }),
  );

  it.effect.each([
    ['while filtering', { filtering: true }],
    ['without a file', { viewed: undefined, filtering: false }],
    ['with files in the queue', { waiting: [1, 0], undo: 'Cleared 1 file', returnable: 1 }],
  ] as const)('starts with the same rows %s', ([, now]) =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, { ...props, ...now });

      yield* play.press('k', shortcut);

      const labels = Locator.all(play.root.container, Locator.className('paletteName'));

      expect(labels.map(Locator.textOf)).toEqual([
        'Go to file…',
        'Search text in changes',
        'Show comments',
        'Current file…',
        'Review queue…',
        'Filter and group files…',
        'Diff view…',
        'Settings',
        'Hotkeys…',
      ]);
    }),
  );

  it.effect('says which file is the current one, and opens nothing without one', () =>
    Effect.gen(function* () {
      const play = yield* openList(/^Current file…guide\.md/u, { shown: 'part', view: 'source' });

      yield* play
        .expect(HtmlLocator.role('group', { name: 'Current file' }))
        .toHaveText(
          'Current fileMark file as viewedMComment on fileShiftCOpen file beside diffOOpen in editorE' +
            'Show the whole fileShow preview',
        );

      const none = yield* HtmlPlay.make(CommandMenu, { ...props, viewed: undefined });

      yield* none.press('k', shortcut);
      yield* none.expect(option(/^Current file…$/u)).toHaveAttribute('aria-disabled', 'true');
    }),
  );

  it.effect.each([
    [{ viewed: undefined, clearable: 0 }, 'true'],
    [{ viewed: undefined, clearable: 0, returnable: 1 }, false],
  ] as const)('dims the review queue only when nothing in it can run', ([now, dimmed]) =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, { ...props, ...now });

      yield* play.press('k', shortcut);
      yield* play.expect(option(queueList)).toHaveAttribute('aria-disabled', dimmed);
    }),
  );

  it.effect('steps into a list of choices and back with Backspace', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, props);

      yield* play.press('k', shortcut);
      yield* play.click(option(filterList));
      yield* play.expect(options).toHaveCount(8);
      yield* play.type(search, 'docs');
      yield* play.expect(options).toHaveCount(1);
      yield* play.keydown(search, 'Backspace');
      yield* play.expectIgnored();
      yield* play.expect(options).toHaveCount(1);
      yield* play.type(search, '');
      yield* play.keydown(search, 'Backspace', { composing: true });
      yield* play.expectIgnored();
      yield* play.expect(options).toHaveCount(8);
      yield* play.keydown(search, 'Backspace');
      yield* play.expect(options).toHaveCount(9);
      yield* play.press('k', shortcut);
      yield* play.press('k', shortcut);
      yield* play.expect(options).toHaveCount(9);
    }),
  );

  it.effect('finds a renamed file by its old path, also when typed in full', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, props);

      yield* play.press('p', shortcut);
      yield* play.type(search, 'press.ts');
      yield* play.expect(options).toHaveCount(1);
      yield* play.type(search, 'src/ui/button.ts');
      yield* play.keydown(search, 'Enter');
      expect(play.root.emitted.at(-1)).toEqual({ _tag: 'PickedFile', index: 0 });
    }),
  );

  it.effect('says how many files it leaves out of a long list', () =>
    Effect.gen(function* () {
      const files = Array.from({ length: 150 }, (_, index) => ({
        path: 'file' + index + '.ts',
        status: 'M',
      }));

      const play = yield* HtmlPlay.make(CommandMenu, {
        ...props,
        files,
        order: Array.from(files.keys()),
      });

      yield* play.press('p', shortcut);
      yield* play.expect(options).toHaveCount(100);
      yield* play.expect(Locator.text('50 more. Type to find them.')).toExist();
      yield* play.type(search, 'file14');
      yield* play.expect(options).toHaveCount(15);
      yield* play.expect(Locator.className('paletteMore')).toBeAbsent();
    }),
  );

  it.effect('searches only the names shown in a list of choices', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, {
        ...props,
        kinds: [
          { name: 'Code', count: 2, picked: false },
          { name: 'Tests', count: 1, picked: false },
        ],
      });

      yield* play.press('k', shortcut);
      yield* play.click(option(filterList));
      yield* play.type(search, 'tests');
      yield* play.keydown(search, 'Enter');
      expect(play.root.emitted).toEqual([{ _tag: 'PickedKind', kind: 'Tests' }]);
    }),
  );

  it.effect('moves with the arrow keys and says when a choice turns a filter off', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, props);

      yield* play.press('k', shortcut);
      yield* play.type(search, 'by kind:');
      yield* play.expect(option(/^Stop filtering by kind: Code/u)).toExist();
      yield* play.keydown(search, 'ArrowDown');
      yield* play.keydown(search, 'Enter');
      expect(play.root.emitted).toEqual([{ _tag: 'PickedKind', kind: 'Docs' }]);
    }),
  );

  it.effect('lists every hotkey to read, found by what it does', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, props);

      yield* play.press('k', shortcut);
      yield* play.click(option(/^Hotkeys…/u));
      yield* play.expect(options).toHaveCount(Object.keys(commands).length);
      yield* play.type(search, 'next file');
      yield* play.expect(options).toHaveText('Next fileShiftJ');
      yield* play.type(search, '');
      yield* play.keydown(search, 'Backspace');
      yield* play.expect(options).toHaveCount(9);
    }),
  );

  it.effect('comments on the whole review, without a hotkey', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, props);
      const row = option(/^Comment on whole review$/u);

      yield* play.press('k', shortcut);
      yield* play.type(search, 'comment on whole review');
      yield* play.click(row);
      expect(play.root.emitted).toEqual([{ _tag: 'PickedReviewComment' }]);
    }),
  );

  it.effect('draws keys as symbols that screen readers can still name', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, props);
      const symbols = Locator.className('keySymbol');

      yield* play.press('k', shortcut);
      yield* play.expect(symbols).toHaveCount(1);
      yield* play.click(option(/^Hotkeys…/u));
      yield* play.expect(symbols).toHaveCount(12);
      yield* play.expect(Locator.className('keyName')).toHaveCount(12);
    }),
  );

  it.effect.each([
    ['Search text in changes', { _tag: 'PickedHotkey', id: 'search' }],
    ['Next change', { _tag: 'PickedHotkey', id: 'nextChange' }],
    ['Hotkeys on a keyboard', { _tag: 'PickedHotkey', id: 'keyboard' }],
    ['Previous change', { _tag: 'PickedHotkey', id: 'previousChange' }],
    ['Next file', { _tag: 'PickedHotkey', id: 'nextFile' }],
    ['Previous file', { _tag: 'PickedHotkey', id: 'previousFile' }],
    ['Mark change or selected lines as viewed', { _tag: 'PickedHotkey', id: 'viewedChange' }],
    ['Select lines', { _tag: 'PickedHotkey', id: 'selectLines' }],
    ['Mark file as viewed', { _tag: 'PickedViewed' }],
    ['Add to queue', { _tag: 'PickedReview' }],
    ['Settings', { _tag: 'PickedSettings' }],
  ] as const)('runs %s from the list of hotkeys', ([name, event]) =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, props);

      yield* play.press('k', shortcut);
      yield* play.click(option(/^Hotkeys…/u));
      yield* play.type(search, name);
      yield* play.keydown(search, 'Enter');
      expect(play.root.emitted).toEqual([event]);
      yield* play.expect(search).toBeAbsent();
    }),
  );

  it.effect.each([
    ['Search commands', 'Commands'],
    ['Go to file', 'Go to file'],
  ] as const)('goes from the list of hotkeys to the list of %s', ([name, dialog]) =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, props);

      yield* play.press('k', shortcut);
      yield* play.click(option(/^Hotkeys…/u));
      yield* play.type(search, name);
      yield* play.keydown(search, 'Enter');
      yield* play.expect(HtmlLocator.role('dialog', { name: dialog })).toExist();
      yield* play.expect(search).toHaveValue('');
      expect(play.root.emitted).toEqual([]);
    }),
  );

  it.effect('dims what needs a file while every file is hidden', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, { ...props, viewed: undefined });

      yield* play.press('k', shortcut);

      for (const name of ['Next change', 'Mark file as viewed']) {
        yield* play.type(search, name);
        yield* play.expect(option(/viewed|change/u)).toHaveAttribute('aria-disabled', 'true');
        yield* play.keydown(search, 'Enter');
        expect(play.root.emitted).toEqual([]);
      }

      yield* play.type(search, 'search text');

      yield* play.expect(option(/^Search text in changes/u)).toHaveText(/^Search text in changes/u);
      yield* play.keydown(search, 'Enter');
      expect(play.root.emitted).toEqual([{ _tag: 'PickedHotkey', id: 'search' }]);
    }),
  );

  it.effect('offers the editor for every file but a deleted one', () =>
    Effect.gen(function* () {
      const gone = yield* HtmlPlay.make(CommandMenu, { ...props, deleted: true });

      yield* gone.press('k', shortcut);
      yield* gone.type(search, 'open in editor');
      yield* gone.expect(option(/^Open in editor/u)).toHaveAttribute('aria-disabled', 'true');

      const play = yield* HtmlPlay.make(CommandMenu, props);

      yield* play.press('k', shortcut);
      yield* play.type(search, 'open in editor');
      yield* play.keydown(search, 'Enter');
      expect(play.root.emitted).toEqual([{ _tag: 'PickedHotkey', id: 'editor' }]);
    }),
  );

  it.effect('copies only while something in the diff is selected', () =>
    Effect.gen(function* () {
      const idle = yield* HtmlPlay.make(CommandMenu, props);
      const play = yield* HtmlPlay.make(CommandMenu, { ...props, copyable: true });

      yield* idle.press('k', shortcut);
      yield* idle.type(search, 'copy');
      yield* idle.expect(option(/^Copy selection/u)).toHaveAttribute('aria-disabled', 'true');
      yield* idle.keydown(search, 'Enter');
      expect(idle.root.emitted).toEqual([]);

      yield* play.press('k', shortcut);
      yield* play.type(search, 'copy');
      yield* play.keydown(search, 'Enter');
      expect(play.root.emitted).toEqual([{ _tag: 'PickedHotkey', id: 'copy' }]);
    }),
  );

  it.effect.each([
    ['Collapse all files', { _tag: 'FoldedFiles', closed: true }],
    ['Expand all files', { _tag: 'FoldedFiles', closed: false }],
    ['Collapse all folders', { _tag: 'FoldedFolders', closed: true }],
    ['Expand all folders', { _tag: 'FoldedFolders', closed: false }],
  ] as const)('runs %s, and dims it when it would do nothing', ([name, event]) =>
    Effect.gen(function* () {
      const list = name.endsWith('files') ? viewList : filterList;
      const play = yield* openList(list);

      yield* play.click(HtmlLocator.role('option', { name }));
      expect(play.root.emitted).toEqual([event]);
      yield* play.expect(search).toBeAbsent();

      const folds = { open: !event.closed, closed: event.closed };

      const idle = yield* HtmlPlay.make(CommandMenu, {
        ...props,
        fileFolds: folds,
        folderFolds: folds,
      });

      yield* idle.press('k', shortcut);
      yield* idle.type(search, name);

      yield* idle
        .expect(HtmlLocator.role('option', { name }))
        .toHaveAttribute('aria-disabled', 'true');

      yield* idle.keydown(search, 'Enter');
      expect(idle.root.emitted).toEqual([]);
      yield* idle.expect(search).toExist();
    }),
  );

  it.effect('gives the focus back before the sidebar can close', () =>
    Effect.gen(function* () {
      const play = yield* openList(viewList);

      yield* play.click(option(/^Show or hide sidebar/u));
      yield* play.expect(search).toBeAbsent();
      expect(play.root.emitted).toEqual([]);

      yield* TestAnimationFrames.fire();
      yield* TestAnimationFrames.fire();
      yield* TestHost.settle;
      expect(play.root.emitted).toEqual([{ _tag: 'PickedSidebar' }]);
    }),
  );

  it.effect('opens a file named like a hotkey', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, {
        ...props,
        files: [{ path: 'src/ui/commands.ts', status: 'M' }],
        order: [0],
      });

      yield* play.press('p', shortcut);
      yield* play.type(search, 'commands');
      yield* play.keydown(search, 'Enter');
      expect(play.root.emitted.at(-1)).toEqual({ _tag: 'PickedFile', index: 0 });
    }),
  );

  it.effect('runs the command, not a file with the same name', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, {
        ...props,
        files: [{ path: 'Show all files', status: 'M' }],
        order: [0],
      });

      yield* play.press('k', shortcut);
      yield* play.type(search, 'show all');
      yield* play.expect(option(/^Show all files/u)).toHaveCount(1);
      yield* play.keydown(search, 'Enter');
      expect(play.root.emitted).toEqual([{ _tag: 'PickedAll' }]);
    }),
  );

  it.effect('keeps its rows for the whole fade when closed twice in a row', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommandMenu, props);
      const rows = Locator.className('paletteList');

      yield* play.press('k', shortcut);
      yield* play.press('k', shortcut);
      yield* TestClock.adjust('100 millis');
      yield* play.press('k', shortcut);
      yield* play.press('k', shortcut);
      yield* TestClock.adjust('150 millis');
      yield* play.expect(rows).toExist();
      yield* TestClock.adjust('50 millis');
      yield* play.expect(rows).toBeAbsent();
    }),
  );

  it.effect('compares with another branch from the menu, and not with B', () =>
    Effect.gen(function* () {
      const bases = {
        parent: { name: 'feat/parent', files: 3 },
        default: { name: 'origin/main', files: 12 },
        others: ['fix/older'],
      };

      const play = yield* HtmlPlay.make(CommandMenu, { ...props, bases });

      yield* play.press('b');
      yield* play.expectIgnored();
      yield* play.press('k', shortcut);
      yield* play.type(search, 'compare with another');
      yield* play.keydown(search, 'Enter');
      expect(play.root.emitted).toEqual([{ _tag: 'OpenedBases' }]);
      yield* play.keydown(search, 'Enter');
      expect(play.root.emitted.at(-1)).toEqual({ _tag: 'PickedBase', name: 'feat/parent' });
      yield* play.expect(search).toBeAbsent();
    }),
  );

  it.effect('changes the width of the diff from the menu', () =>
    Effect.gen(function* () {
      const play = yield* openList(viewList);

      yield* play.click(option(/^Resize diff$/u));
      expect(play.root.emitted).toEqual([{ _tag: 'PickedWidth' }]);
      yield* play.expect(search).toBeAbsent();
    }),
  );

  it.effect('says that the branches are still being read', () =>
    Effect.gen(function* () {
      const play = yield* openList(viewList);

      yield* play.click(option(/^Compare with another branch…/u));
      yield* play.expect(Locator.text('Reading branches…')).toExist();
    }),
  );
});
