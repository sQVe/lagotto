import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlCommand } from 'effect/ui/html';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';
import { NumberField } from 'effect/ui/kit';
import { Locator, Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import { defaultChoices } from '../../core/choices/choices.ts';
import type { ChoiceChanges, Choices } from '../../core/choices/choices.ts';
import type { LagottoFile } from '../../core/review.ts';
import { ResizePanel } from '../../kit/controls/resizer.ts';
import { IgnoreHeldEnter } from '../../kit/overlays/heldEnter.ts';
import { RestPointer } from '../../kit/overlays/restingPointer.ts';
import { ActionMenu } from '../ActionMenu.ts';
import { CommandMenu } from '../CommandMenu/CommandMenu.ts';
import { FileFilter } from '../FileFilter.ts';
import {
  CheckFont,
  FadeSwitcher,
  FocusDiff,
  FocusProject,
  FocusSetting,
  KeepFocus,
  ReadFonts,
  WaitForNotice,
} from '../ReviewView/browser.ts';
import { ReviewMessage } from '../ReviewView/definition.ts';
import {
  FindBases,
  FindBranches,
  FindProject,
  ReadAgain,
  ReadReview,
  SaveChoices,
  SaveMarks,
  UseVersion,
} from '../ReviewView/host.ts';
import { ReviewViewNoDeps } from '../ReviewView/ReviewView.ts';
import { ViewMenu } from '../ViewMenu.ts';

const file = (path: string) => ({
  path,
  status: 'M',
  first: 0,
  pages: [1],
  group: 'code' as const,
  additions: 1,
  deletions: 0,
});

const start = Effect.fn('start')(function* (
  choices: Partial<typeof Choices.Type> = {},
  lagottoFile?: typeof LagottoFile.Type,
  props: { readonly picksFolders?: boolean } = {},
) {
  const scene = yield* HtmlScene.make(ReviewViewNoDeps, props);

  const review = {
    id: 'loaded',
    folder: '/code/lagotto',
    repository: '/work/.git',
    branch: 'topic',
    base: 'origin/main',
    files: [file('view.ts'), file('view.ts.snap'), file('pnpm-lock.yaml')],
    ...(lagottoFile === undefined ? {} : { lagottoFile }),
  };

  scene.resolve(
    ReadReview,
    ReviewMessage.LoadedReview({
      comments: { shown: [] },
      review,
      marks: { viewed: [], parts: [], changed: [], queue: [], cleared: [] },
      choices: { ...defaultChoices, ...choices },
      repositories: [
        { folder: '/code/lagotto/.git', name: 'lagotto', path: '~/code/lagotto', current: true },
        { folder: '/code/shop/.git', name: 'shop', path: '~/code/shop', current: false },
      ],
    }),
  );

  return scene.expectMount(ResizePanel({}));
});

const field = (place: string) => HtmlLocator.role('textbox', { name: 'Hide files in ' + place });
const projects = HtmlLocator.role('button', { name: 'Projects' });
const openProject = HtmlLocator.role('button', { name: 'Open project…' });

/** The name of a row is the name of the project and where it is. */
const projectRow = (name: string) => HtmlLocator.role('button', { name: name + ' ~/code/' + name });

const backToList = HtmlLocator.role('button', { name: 'All projects' });
/** Goes from the page of the open project to that of the other one. */

const openShop = (scene: Effect.Success<ReturnType<typeof start>>) => {
  scene.click(backToList);
  scene.expectExact(FocusProject.make({ from: '/code/lagotto/.git' }));
  scene.resolve(FocusProject, ReviewMessage.MovedFocus());
  scene.click(projectRow('shop'));
  scene.expectExact(FocusProject.make({}));
  scene.resolve(FocusProject, ReviewMessage.MovedFocus());
};

const hides = (folder: string) => ({ elsewhere: { [folder]: '*.ts' } });
const showHidden = (count: number) => Locator.text(`Show ${count} hidden`);

const saved = (changes: typeof ChoiceChanges.Type) => ReviewMessage.SavedChoices({ changes });

it.effect('changes the same choices as the menus, at once', () =>
  Effect.gen(function* () {
    const scene = yield* start();

    scene.click(HtmlLocator.role('button', { name: 'Settings' }));
    scene.resolve(HtmlCommand.WaitForPaint, undefined);
    scene.click(HtmlLocator.role('button', { name: 'Diff' }));
    scene.expect(HtmlLocator.role('button', { name: 'Put back Wrap long lines' })).toBeAbsent();
    scene.click(HtmlLocator.role('switch', { name: 'Wrap long lines' }));
    scene.expectExact(SaveChoices.make({ changes: { wrap: false } }));
    scene.resolve(SaveChoices, saved({ wrap: false }));
    scene.childEmit(ViewMenu, { _tag: 'PickedLayout', layout: 'split' });
    scene.resolve(SaveChoices, saved({ layout: 'split' }));
    scene.expect(HtmlLocator.role('combobox', { name: 'Layout' })).toHaveValue('split');

    scene.click(HtmlLocator.role('button', { name: 'Put back Layout' }));

    scene.expectExact(
      SaveChoices.make({ changes: { layout: 'automatic' } }),
      FocusSetting.make({ setting: 'layout' }),
    );

    scene.resolve(SaveChoices, saved({ layout: 'automatic' }));
    scene.resolve(FocusSetting, ReviewMessage.MovedFocus());
    scene.expect(HtmlLocator.role('button', { name: 'Put back Layout' })).toBeAbsent();
  }),
);

it.effect('opens at the setting that the command menu found', () =>
  Effect.gen(function* () {
    const scene = yield* start();

    scene.childEmit(CommandMenu, { _tag: 'PickedSettings', page: 'projects', setting: 'hide' });
    scene.resolve(HtmlCommand.WaitForPaint, undefined);
    scene.expect(field('lagotto')).toExist();
    scene.expectExact(FocusSetting.make({ setting: 'hide' }));
    scene.resolve(FocusSetting, ReviewMessage.MovedFocus());
  }),
);

it.effect('shows the keyboard from the command menu, without letters while they are off', () =>
  Effect.gen(function* () {
    const scene = yield* start({ letters: false });
    const picture = HtmlLocator.role('dialog', { name: 'Hotkeys on a keyboard' });

    scene.childEmit(CommandMenu, { _tag: 'PickedHotkey', id: 'keyboard' });
    scene.resolve(HtmlCommand.WaitForPaint, undefined);
    scene.expect(picture).toExist();
    scene.expect(Locator.text('Half a page down')).toExist();
    scene.expect(Locator.text('Next change')).toBeAbsent();
  }),
);

it.effect('says what is wrong with an editor command, and saves it as it is', () =>
  Effect.gen(function* () {
    const scene = yield* start();
    const editor = HtmlLocator.role('textbox', { name: 'Editor command' });
    const fault = Locator.text('Add {file} where the file goes.');

    scene.childEmit(CommandMenu, { _tag: 'PickedSettings', page: 'diff', setting: 'editor' });
    scene.resolve(HtmlCommand.WaitForPaint, undefined);
    scene.resolve(FocusSetting, ReviewMessage.MovedFocus());
    scene.expect(editor).toHaveValue('');
    scene.expect(fault).toBeAbsent();

    for (const command of ['zed', 'zed {file}:{line}']) {
      scene.type(editor, command);
      scene.expectExact(SaveChoices.make({ changes: { editor: command } }));
      scene.resolve(SaveChoices, saved({ editor: command }));

      if (command === 'zed') {
        scene.expect(fault).toExist();
      } else {
        scene.expect(fault).toBeAbsent();
      }
    }
  }),
);

it.effect('changes how code looks, at once', () =>
  Effect.gen(function* () {
    const scene = yield* start();

    scene.click(HtmlLocator.role('button', { name: 'Settings' }));
    scene.resolve(HtmlCommand.WaitForPaint, undefined);

    scene.childEmit(NumberField, { _tag: 'Updated', value: 14, reason: 'increment-press' });
    scene.expectExact(SaveChoices.make({ changes: { textSize: 14 } }));
    scene.resolve(SaveChoices, saved({ textSize: 14 }));

    scene.change(HtmlLocator.role('combobox', { name: 'Tab width' }), '8');
    scene.expectExact(SaveChoices.make({ changes: { tabWidth: 8 } }));
    scene.resolve(SaveChoices, saved({ tabWidth: 8 }));

    scene.change(HtmlLocator.role('combobox', { name: 'Syntax theme' }), 'gruvbox');
    scene.expectExact(SaveChoices.make({ changes: { syntaxTheme: 'gruvbox' } }));
    scene.resolve(SaveChoices, saved({ syntaxTheme: 'gruvbox' }));
    scene.expect(Locator.className('review')).toHaveAttribute('data-syntax', 'gruvbox');
  }),
);

it.effect('lets the reader choose the key that saves a comment', () =>
  Effect.gen(function* () {
    const scene = yield* start();
    const key = HtmlLocator.role('combobox', { name: 'Save a comment with' });

    scene.childEmit(CommandMenu, { _tag: 'PickedSettings', page: 'diff', setting: 'commentKey' });
    scene.resolve(HtmlCommand.WaitForPaint, undefined);
    scene.resolve(FocusSetting, ReviewMessage.MovedFocus());
    scene.expect(key).toHaveValue('shiftEnter');
    scene.change(key, 'enter');
    scene.expectExact(SaveChoices.make({ changes: { commentKey: 'enter' } }));
    scene.resolve(SaveChoices, saved({ commentKey: 'enter' }));
    scene.expect(key).toHaveValue('enter');
  }),
);

it.effect('lets the reader turn the letter keys off', () =>
  Effect.gen(function* () {
    const scene = yield* start();
    const letters = HtmlLocator.role('switch', { name: 'Letter keys' });

    scene.childEmit(CommandMenu, { _tag: 'PickedSettings', page: 'diff', setting: 'letters' });
    scene.resolve(HtmlCommand.WaitForPaint, undefined);
    scene.resolve(FocusSetting, ReviewMessage.MovedFocus());
    scene.expect(letters).toHaveAttribute('aria-checked', 'true');
    scene.click(letters);
    scene.expectExact(SaveChoices.make({ changes: { letters: false } }));
    scene.resolve(SaveChoices, saved({ letters: false }));
    scene.expect(letters).toHaveAttribute('aria-checked', 'false');
  }),
);

it.effect('says when the font is not on this computer, also when it was chosen before', () =>
  Effect.gen(function* () {
    const scene = yield* start({ font: 'Gone' });
    const font = HtmlLocator.role('combobox', { name: 'Font' });
    const missing = 'Not found, or without Latin letters, so IBM Plex Mono is used.';

    scene.click(HtmlLocator.role('button', { name: 'Settings' }));
    scene.resolve(HtmlCommand.WaitForPaint, undefined);
    scene.expectExact(CheckFont.make({ font: 'Gone' }));
    scene.resolve(CheckFont, ReviewMessage.CheckedFont({ lacksFont: true }));
    scene.expect(Locator.text(missing)).toExist();

    scene.focus(font);
    scene.resolve(ReadFonts, ReviewMessage.FoundFonts({ fonts: ['Fira Code'] }));
    scene.type(font, 'Fira Code');

    scene.expectExact(
      CheckFont.make({ font: 'Fira Code' }),
      SaveChoices.make({ changes: { font: 'Fira Code' } }),
    );

    scene.resolve(CheckFont, ReviewMessage.CheckedFont({ lacksFont: false }));
    scene.resolve(SaveChoices, saved({ font: 'Fira Code' }));
    scene.expect(Locator.text(missing)).toBeAbsent();
  }),
);

it.effect('hides whitespace changes by the same choice as the View menu, and puts it back', () =>
  Effect.gen(function* () {
    const scene = yield* start();
    const whitespace = HtmlLocator.role('switch', { name: 'Hide whitespace changes' });
    const back = HtmlLocator.role('button', { name: 'Put back Hide whitespace changes' });

    scene.click(HtmlLocator.role('button', { name: 'Settings' }));
    scene.resolve(HtmlCommand.WaitForPaint, undefined);
    scene.click(HtmlLocator.role('button', { name: 'Diff' }));
    scene.expect(whitespace).toBeChecked();
    scene.click(whitespace);
    scene.expectExact(SaveChoices.make({ changes: { hideWhitespace: false } }));
    scene.resolve(SaveChoices, saved({ hideWhitespace: false }));
    scene.expect(whitespace).toBeChecked(false);
    scene.click(back);

    scene.expectExact(
      SaveChoices.make({ changes: { hideWhitespace: true } }),
      FocusSetting.make({ setting: 'hideWhitespace' }),
    );

    scene.resolve(SaveChoices, saved({ hideWhitespace: true }));
    scene.resolve(FocusSetting, ReviewMessage.MovedFocus());
    scene.childEmit(ViewMenu, { _tag: 'PickedWhitespace', hide: false });
    scene.resolve(SaveChoices, saved({ hideWhitespace: false }));
    scene.expect(whitespace).toBeChecked(false);
  }),
);

it.effect('hides files from all three places, and says by which', () =>
  Effect.gen(function* () {
    const scene = yield* start({ hide: 'view.ts' }, { hide: ['*.snap'] });

    scene
      .expect(showHidden(2))
      .toHaveAttribute('data-tip', '2 of 3 files hidden, 1 by lagotto.json');

    scene.childEmit(FileFilter, { _tag: 'PickedSettings' });
    scene.resolve(HtmlCommand.WaitForPaint, undefined);
    scene.expect(field('lagotto')).toHaveValue('view.ts');
    scene.click(backToList);
    scene.resolve(FocusProject, ReviewMessage.MovedFocus());
    scene.type(field('all projects'), '*.yaml');
    scene.expectExact(SaveChoices.make({ changes: { hideEverywhere: '*.yaml' } }));
    scene.resolve(SaveChoices, saved({ hideEverywhere: '*.yaml' }));

    scene
      .expect(showHidden(3))
      .toHaveAttribute('data-tip', '3 of 3 files hidden, 1 by lagotto.json, 1 in all projects');
  }),
);

it.effect('says what lagotto.json hides while the sidebar is closed too', () =>
  Effect.gen(function* () {
    const scene = yield* start({ sidebar: false }, { hide: ['*.snap'] });
    const state = 'topic against origin/main, 2 of 3 files shown, hidden: 1 by lagotto.json';

    const below = Locator.className('hiddenBelow');
    const showBelow = Locator.text('Show all').pipe(Locator.inside(below));

    scene.expect(HtmlLocator.role('button', { name: 'Show sidebar, ' + state })).toExist();
    scene.expect(below).toHaveText('1 of 3 files hidden, 1 by lagotto.jsonShow all');
    scene.click(showBelow);
    scene.resolve(KeepFocus, ReviewMessage.MovedFocus());
    scene.expect(below).toBeAbsent();
  }),
);

it.effect('clearing can be undone while the sidebar is closed', () =>
  Effect.gen(function* () {
    const scene = yield* start({ sidebar: false });
    const below = Locator.className('hiddenBelow');
    const undo = Locator.text('Undo').pipe(Locator.inside(below));

    scene.expect(below).toBeAbsent();
    scene.childEmit(CommandMenu, { _tag: 'PickedClear' });
    scene.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [] }));
    scene.expect(below).toHaveText('3 files clearedUndo');

    scene.click(undo);
    scene.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [] }));
    scene.expect(below).toBeAbsent();
  }),
);

it.effect('Show all passes over the other places without changing them, until the reload', () =>
  Effect.gen(function* () {
    const scene = yield* start({ hideEverywhere: '*.yaml' }, { hide: ['*.snap'] });

    scene.click(showHidden(2)).expectExact(KeepFocus.make({}));
    scene.resolve(KeepFocus, ReviewMessage.MovedFocus());
    scene.expect(HtmlLocator.role('status')).toHaveText('3 files');

    scene.childEmit(FileFilter, { _tag: 'PickedSettings' });
    scene.resolve(HtmlCommand.WaitForPaint, undefined);
    scene.click(backToList);
    scene.resolve(FocusProject, ReviewMessage.MovedFocus());
    scene.expect(field('all projects')).toHaveValue('*.yaml');
    scene.type(field('all projects'), '*.lock, *.yaml');
    scene.resolve(SaveChoices, saved({ hideEverywhere: '*.lock, *.yaml' }));

    scene
      .expect(showHidden(1))
      .toHaveAttribute('data-tip', '1 of 3 files hidden, 1 in all projects');
  }),
);

it.effect('Show all only ends a search when no file is hidden', () =>
  Effect.gen(function* () {
    const scene = yield* start({ hide: '!*.snap' }, { hide: ['*.snap'] });

    scene.childEmit(FileFilter, { _tag: 'TypedQuery', query: 'view' });
    scene.childEmit(CommandMenu, { _tag: 'PickedAll' }).expectExact(KeepFocus.make({}));
    scene.resolve(KeepFocus, ReviewMessage.MovedFocus());
    scene.childEmit(FileFilter, { _tag: 'TypedHide', patterns: '' });
    scene.resolve(SaveChoices, saved({ elsewhere: { '/code/lagotto/.git': '' } }));

    scene
      .expect(showHidden(1))
      .toHaveAttribute('data-tip', '1 of 3 files hidden, 1 by lagotto.json');
  }),
);

it.effect('Show all keeps a picked file that lagotto.json hides', () =>
  Effect.gen(function* () {
    const scene = yield* start({}, { hide: ['*.snap'] });

    scene.childEmit(FileFilter, { _tag: 'TypedQuery', query: 'view.ts.snap' });
    scene.childEmit(CommandMenu, { _tag: 'PickedFile', index: 1 });
    scene.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    scene.childEmit(CommandMenu, { _tag: 'PickedAll' }).expectExact(KeepFocus.make({}));
    scene.resolve(KeepFocus, ReviewMessage.MovedFocus());
    scene.expect(HtmlLocator.role('status')).toHaveText('3 files');
  }),
);

it.effect('says in Settings that a choice is not saved', () =>
  Effect.gen(function* () {
    const scene = yield* start();
    const settings = HtmlLocator.role('dialog', { name: 'Settings' });
    const alert = HtmlLocator.role('alert').pipe(Locator.inside(settings));
    const changes = { wrap: false };
    const message = 'The disk is full.';

    scene.click(HtmlLocator.role('button', { name: 'Settings' }));
    scene.resolve(HtmlCommand.WaitForPaint, undefined);
    scene.click(HtmlLocator.role('button', { name: 'Diff' }));
    scene.click(HtmlLocator.role('switch', { name: 'Wrap long lines' }));
    scene.resolve(SaveChoices, ReviewMessage.FailedSave({ changes, message }));
    scene.expect(alert).toHaveText(message);
  }),
);

it.effect('opens the review when lagotto.json is wrong, and says what is', () =>
  Effect.gen(function* () {
    const problem = 'lagotto.json on origin/main is not a JSON object.';
    const scene = yield* start({}, { hide: [], problem });

    scene.expect(HtmlLocator.role('alert')).toHaveText(problem);
    scene.expect(HtmlLocator.role('status')).toHaveText('3 files');
    scene.click('Close');
    scene.expect(HtmlLocator.role('alert')).toBeAbsent();
    scene.childEmit(FileFilter, { _tag: 'PickedSettings' });
    scene.resolve(HtmlCommand.WaitForPaint, undefined);
    scene.expect(Locator.text(problem)).toExist();
  }),
);

it.effect('has a row for lagotto.json only when the open repository has the file', () =>
  Effect.gen(function* () {
    const shared = Locator.text('Shared with the team');
    const without = yield* start();

    without.childEmit(FileFilter, { _tag: 'PickedSettings' });
    without.resolve(HtmlCommand.WaitForPaint, undefined);
    without.expect(field('lagotto')).toExist();
    without.expect(shared).toBeAbsent();

    const scene = yield* start({}, { hide: ['*.snap'] });

    scene.childEmit(FileFilter, { _tag: 'PickedSettings' });
    scene.resolve(HtmlCommand.WaitForPaint, undefined);
    scene.expect(shared).toExist();
    openShop(scene);
    scene.expect(shared).toBeAbsent();
  }),
);

it.effect('changes what another repository hides, and not this review', () =>
  Effect.gen(function* () {
    const elsewhere = { '/code/shop/.git': 'dist/', '/code/other/.git': 'docs/' };
    const scene = yield* start({ elsewhere, hideEverywhere: '*.yaml' });
    const changes = { elsewhere: { '/code/shop/.git': '*.ts' } };
    const message = 'The disk is full.';

    scene.childEmit(FileFilter, { _tag: 'PickedSettings' });
    scene.resolve(HtmlCommand.WaitForPaint, undefined);
    scene.expect(Locator.text('Change it under All projects. Hides 1 file here.')).toExist();
    openShop(scene);
    scene.expect(field('shop')).toHaveValue('dist/');
    scene.expect(Locator.text('Change it under All projects.')).toExist();
    scene.type(field('shop'), '*.ts');
    scene.expectExact(SaveChoices.make({ changes }));
    scene.resolve(SaveChoices, ReviewMessage.FailedSave({ changes, message }));

    scene
      .expect(showHidden(1))
      .toHaveAttribute('data-tip', '1 of 3 files hidden, 1 in all projects');

    scene.click(HtmlLocator.role('button', { name: 'Put back Hide files' }));
    const cleared = { elsewhere: { '/code/shop/.git': '' } };

    scene.expectExact(
      SaveChoices.make({ changes: cleared }),
      FocusSetting.make({ setting: 'hide' }),
    );

    scene.resolve(SaveChoices, saved(cleared));
    scene.resolve(FocusSetting, ReviewMessage.MovedFocus());
    scene.expect(field('shop')).toHaveValue('');
  }),
);

it.effect('keeps what one repository hides unsaved while another one is saved', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(
      ReadReview,
      ReviewMessage.LoadedReview({
        comments: { shown: [] },
        review: {
          id: 'loaded',
          folder: '/code',
          repository: '/work/.git',
          branch: 'topic',
          base: 'origin/main',
          files: [file('view.ts')],
        },
        marks: { viewed: [], parts: [], changed: [], queue: [], cleared: [] },
        choices: defaultChoices,
        repositories: [],
      }),
    );

    story.send(ReviewMessage.PickedChoices({ changes: hides('a') }));

    story.resolve(
      SaveChoices,
      ReviewMessage.FailedSave({ changes: hides('a'), message: 'The disk is full.' }),
    );

    story.send(saved(hides('b')));
    expect(story.model).toMatchObject({ unsaved: hides('a'), problem: 'The disk is full.' });
    story.send(saved(hides('a')));
    expect(story.model).toMatchObject({ unsaved: {}, problem: undefined });
  }),
);

it.effect('lists the projects, each with a page of its own', () =>
  Effect.gen(function* () {
    const scene = yield* start();

    scene.click(HtmlLocator.role('button', { name: 'Settings' }));
    scene.resolve(HtmlCommand.WaitForPaint, undefined);
    scene.click(projects);
    scene.expect(field('all projects')).toExist();
    scene.expect(projectRow('lagotto')).toExist();
    scene.expect(openProject).toBeAbsent();
    scene.click(projectRow('shop'));
    scene.resolve(FocusProject, ReviewMessage.MovedFocus());
    scene.expect(HtmlLocator.role('heading', { name: 'shop' })).toExist();
    scene.expect(Locator.text('~/code/shop')).toExist();
    scene.expect(field('shop')).toExist();
    scene.click(projects);
    scene.expect(field('all projects')).toExist();
  }),
);

it.effect('starts on the open repository each time Settings opens', () =>
  Effect.gen(function* () {
    const scene = yield* start();
    const settings = HtmlLocator.role('dialog', { name: 'Settings' });

    scene.childEmit(FileFilter, { _tag: 'PickedSettings' });
    scene.resolve(HtmlCommand.WaitForPaint, undefined);
    scene.expect(field('lagotto')).toExist();
    openShop(scene);
    scene.expect(field('shop')).toExist();
    scene.fire(settings, 'cancel');
    scene.childEmit(FileFilter, { _tag: 'PickedSettings' });
    scene.resolve(HtmlCommand.WaitForPaint, undefined);
    scene.expect(field('lagotto')).toExist();
  }),
);

it.effect('opens another project from the list, where a folder can be picked', () =>
  Effect.gen(function* () {
    const scene = yield* start({}, undefined, { picksFolders: true });
    const settings = HtmlLocator.role('dialog', { name: 'Settings' });

    scene.click(HtmlLocator.role('button', { name: 'Settings' }));
    scene.resolve(HtmlCommand.WaitForPaint, undefined);
    scene.click(projects);
    scene.click(openProject);
    scene.expectExact(FadeSwitcher.make({}), FindProject.make({}));
    scene.resolve(FadeSwitcher, ReviewMessage.FadedSwitcher());
    scene.resolve(FindProject, ReviewMessage.FoundProject({ folder: null }));
    scene.expect(settings).toBeAbsent();
  }),
);

it.effect('opens on the project that was right-clicked in the switcher', () =>
  Effect.gen(function* () {
    const scene = yield* start();
    const switcher = HtmlLocator.role('dialog', { name: 'Go to branch' });
    const found = { branches: [], now: 0 };

    scene.click(HtmlLocator.role('button', { name: 'lagottotopic' }));
    scene.expectMount(RestPointer({})).expectMount(IgnoreHeldEnter({})).keepPending(FindBranches);

    for (const repository of ['/code/lagotto/.git', '/code/shop/.git']) {
      scene.resolve(FindBranches, ReviewMessage.FoundBranches({ repository, found }));
    }

    scene.expect(switcher).toExist();
    scene.childEmit(ActionMenu, '0', { _tag: 'PickedProjectSettings', folder: '/code/shop/.git' });
    scene.expect(switcher).toBeAbsent();
    scene.resolve(FadeSwitcher, ReviewMessage.FadedSwitcher());
    scene.resolve(HtmlCommand.WaitForPaint, undefined);
    scene.expect(field('shop')).toExist();
  }),
);

it.effect('names a project only in Lagotto, and puts back the name of its folder', () =>
  Effect.gen(function* () {
    const scene = yield* start();
    const name = HtmlLocator.role('textbox', { name: 'Name of the project' });
    const title = Locator.className('settingsTitle');
    const changes = { names: { '/code/shop/.git': 'Web shop' } };

    scene.childEmit(FileFilter, { _tag: 'PickedSettings' });
    scene.resolve(HtmlCommand.WaitForPaint, undefined);
    openShop(scene);
    scene.expect(name).toHaveAttribute('placeholder', 'shop');
    scene.type(name, 'Web shop');
    scene.expectExact(SaveChoices.make({ changes }));

    // The next name goes along with the one that was not saved.
    scene.resolve(SaveChoices, ReviewMessage.FailedSave({ changes, message: 'It is full.' }));
    scene.expect(title).toHaveText('Web shop');
    scene.expect(name).toHaveAttribute('placeholder', 'shop');

    scene.click(HtmlLocator.role('button', { name: 'Put back Name' }));
    const cleared = { names: { '/code/shop/.git': '' } };

    scene.expectExact(
      SaveChoices.make({ changes: cleared }),
      FocusSetting.make({ setting: 'projectName' }),
    );

    scene.resolve(SaveChoices, saved(cleared));
    scene.resolve(FocusSetting, ReviewMessage.MovedFocus());
    scene.expect(name).toHaveValue('');
    scene.expect(title).toHaveText('shop');
  }),
);

it.effect('compares with another branch once Settings closes, and says when it is not there', () =>
  Effect.gen(function* () {
    const scene = yield* start();
    const settings = HtmlLocator.role('dialog', { name: 'Settings' });
    const compare = HtmlLocator.role('combobox', { name: 'Compare with' });
    const changes = { compareWith: { '/code/lagotto/.git': 'dev' } };
    const missing = 'No branch is named dev, so origin/main counts as the default.';
    const others = ['dev', 'topic'];

    scene.childEmit(FileFilter, { _tag: 'PickedSettings' });
    scene.resolve(HtmlCommand.WaitForPaint, undefined);

    scene.focus(compare);

    scene.resolve(
      FindBases,
      ReviewMessage.FoundBases({ bases: { default: { name: 'origin/main', files: 3 }, others } }),
    );

    scene.type(compare, 'dev');
    // Each letter names another branch, so nothing loads yet.
    scene.expectExact(SaveChoices.make({ changes }));
    scene.resolve(SaveChoices, saved(changes));
    scene.fire(settings, 'cancel');
    scene.expectExact(ReadAgain.make({ version: 1, folder: '/code/lagotto' }));

    scene.resolve(
      ReadAgain,
      ReviewMessage.LoadedAgain({
        version: 1,
        review: {
          id: 'again',
          folder: '/code/lagotto',
          repository: '/work/.git',
          branch: 'topic',
          base: 'origin/main',
          files: [file('view.ts')],
          namedDefault: { name: 'dev', isFound: false },
        },
        marks: { viewed: [], parts: [], changed: [], queue: [], cleared: [] },
        comments: { shown: [] },
      }),
    );

    scene.resolve(UseVersion, ReviewMessage.UsedVersion());
    expect(scene.all(Locator.text(missing))).not.toHaveLength(0);
    scene.resolve(WaitForNotice, ReviewMessage.CompletedNotice());

    scene.childEmit(FileFilter, { _tag: 'PickedSettings' });
    scene.resolve(HtmlCommand.WaitForPaint, undefined);
    scene.expect(compare).toHaveAttribute('aria-description', missing);
    // Nothing changed, so nothing loads.
    scene.fire(settings, 'cancel');
  }),
);
