import type {
  FileTreeRowAttributes,
  FileTreeRowDecoration,
  FileTreeVisibleRow,
} from '@pierre/trees';

import { menuFor, menuForFolder, menuForHeading } from '../../overlays/contextMenu.ts';
import { tip } from '../../overlays/Tooltip.ts';
import { sinceWords } from '../../sinceWords.ts';
import type { Action, Files, TreeFile, View } from '../model.ts';
import { folderPath } from '../paths.ts';
import { headingOf, headingsAbove } from './rows.ts';
import type { Rows } from './rows.ts';
import { changedLines, decorateFile, describeFolder, describeRow, leadingIcon } from './words.ts';

/** What the review knows about its files, in the form that the rows ask for. */
export interface Marks {
  readonly viewed: ReadonlySet<number>;
  /** How many changed lines are left in files that are viewed in part. */
  readonly left: ReadonlyMap<number, number>;
  readonly changed: ReadonlySet<number>;
  readonly postponed: ReadonlySet<number>;
  /** Whether each cleared file changed since. */
  readonly cleared: ReadonlyMap<number, boolean>;
  readonly updated: ReadonlySet<number>;
  readonly outdated: ReadonlySet<number>;
  readonly commented: ReadonlySet<number>;
}

interface Context {
  readonly files: () => Files;
  readonly rows: () => Pick<Rows, 'indices' | 'pathOf' | 'inexact' | 'beside' | 'counts'>;
  readonly shown: () => View;
  /** The row of the current file. */
  readonly current: () => string | undefined;
  readonly marks: () => Marks;
  readonly selection: () => ReadonlySet<number>;
  /** How many selected files each folder holds. */
  readonly selectedIn: () => ReadonlyMap<string, number>;
}

/** What each row of the tree shows and says. */
export interface RowContent {
  readonly decorate: (row: FileTreeVisibleRow) => FileTreeRowDecoration | null;
  readonly attributes: (row: FileTreeVisibleRow) => FileTreeRowAttributes;
  /** The action of the section that a row is in. */
  readonly actionOf: (path: string) => Action | undefined;
  readonly canClear: (index: number) => boolean;
}

const flag = (isOn: boolean) => (isOn ? '' : undefined);

const postponedIn = ({ queue, viewed }: View) => {
  const done = new Set(viewed);
  const postponed = queue.filter(({ index, off }) => off && !done.has(index));

  return new Set(postponed.map(({ index }) => index));
};

export const marksOf = (view: View): Marks => ({
  viewed: new Set(view.viewed),
  left: new Map(view.parts.map((part) => [part.index, part.left])),
  changed: new Set(view.changed),
  postponed: postponedIn(view),
  cleared: new Map(view.cleared.map((file) => [file.index, file.changed])),
  updated: new Set(view.updated),
  outdated: new Set(view.outdated.map(({ index }) => index)),
  commented: new Set(view.commented),
});

export const rowContent = ({
  files,
  rows,
  shown,
  current,
  marks,
  selection,
  selectedIn,
}: Context): RowContent => {
  const indexAt = (path: string) => rows().indices.get(path) ?? -1;

  const countIn = (row: FileTreeVisibleRow) => rows().counts.get(row.path) ?? 0;

  const fileAt = (path: string) => files()[indexAt(path)];

  const isViewed = (row: FileTreeVisibleRow) => marks().viewed.has(indexAt(row.path));

  const isUnread = (row: FileTreeVisibleRow) => marks().cleared.get(indexAt(row.path)) === false;

  const sinceFor = (index: number) => {
    const wasCleared = marks().cleared.get(index);

    if (wasCleared !== undefined) {
      return wasCleared ? sinceWords.cleared : undefined;
    }

    return marks().changed.has(index) ? sinceWords.viewed : undefined;
  };

  const reasonFor = (row: FileTreeVisibleRow) => {
    const index = indexAt(row.path);

    return { isOff: marks().postponed.has(index), since: sinceFor(index) };
  };

  const canClear = (index: number) =>
    !marks().viewed.has(index) && marks().cleared.get(index) !== false && !marks().left.has(index);

  const iconFor = (row: FileTreeVisibleRow) => {
    if (isViewed(row)) {
      return 'check';
    }

    if (isUnread(row)) {
      return 'unread';
    }

    const { isOff, since } = reasonFor(row);

    if (isOff) {
      return 'off';
    }

    return since !== undefined ? 'changed' : undefined;
  };

  /** A closed folder says it for the files in it. */
  const isAmong = (marked: ReadonlySet<number>, row: FileTreeVisibleRow) =>
    row.kind === 'directory'
      ? !row.isExpanded &&
        Array.from(marked).some((index) => rows().pathOf.get(index)?.startsWith(row.path) === true)
      : marked.has(indexAt(row.path));

  const newsFor = (row: FileTreeVisibleRow) =>
    (isAmong(marks().updated, row) ? ' · Updated' : '') +
    (isAmong(marks().outdated, row) ? ' · Out of date' : '');

  /** How far the reader is with a file, for its looks. */
  const progressOf = (row: FileTreeVisibleRow) => ({
    'data-viewed': flag(isViewed(row) || isUnread(row)),
    'data-updated': flag(isAmong(marks().updated, row)),
    'data-outdated': flag(isAmong(marks().outdated, row)),
  });

  const hasComments = ({ kind, path }: FileTreeVisibleRow) =>
    kind === 'file' && marks().commented.has(indexAt(path));

  const isOutside = ({ path }: FileTreeVisibleRow) =>
    shown().outside !== undefined && rows().indices.get(path) === shown().outside;

  const describeFile = (row: FileTreeVisibleRow, file: typeof TreeFile.Type) => {
    const index = indexAt(row.path);
    const linesLeft = marks().left.get(index);
    const lines = changedLines(file, index, shown());

    const { text, words } = describeRow(
      { ...file, lines, unread: isUnread(row) },
      isViewed(row),
      linesLeft,
      isOutside(row),
    );

    const { isOff, since } = reasonFor(row);

    const why =
      (since === undefined ? '' : ' · ' + since) + (isOff ? ' · You moved this to the end' : '');

    const comments = hasComments(row) ? ' · Has comments' : '';

    const news = newsFor(row);

    return { text, words: words + why + news + comments };
  };

  const isHeading = (row: FileTreeVisibleRow) =>
    row.kind === 'directory' && row.depth < headingsAbove(shown().grouped);

  const hidesCurrent = (row: FileTreeVisibleRow) =>
    row.kind === 'directory' && !row.isExpanded && current()?.startsWith(row.path) === true;

  const isSelected = (row: FileTreeVisibleRow) =>
    row.kind === 'file'
      ? selection().has(indexAt(row.path))
      : !row.isExpanded && selectedIn().has(row.path);

  const folderFor = (row: FileTreeVisibleRow) => {
    const selected = selectedIn().get(row.path);

    return describeFolder(countIn(row), hidesCurrent(row), selected);
  };

  const sectionOf = (row: FileTreeVisibleRow) =>
    row.depth === 0
      ? shown().sections.find((section) => headingOf(section) === row.path)
      : undefined;

  const actionOf = (path: string) =>
    shown().actions.find(({ section }) => path.startsWith(section + '/'));

  const buttonOn = (row: FileTreeVisibleRow) =>
    row.depth === 0 ? actionOf(row.path)?.heading : undefined;

  const decorateFolder = (row: FileTreeVisibleRow) => {
    if (isHeading(row)) {
      const { note } = sectionOf(row) ?? {};
      const text = note ?? String(countIn(row));
      const parts = note === undefined ? {} : { parts: [{ text, color: 'inherit' }] };
      const button = buttonOn(row);

      return { text, ...parts, ...(button ? leadingIcon(button.icon) : {}) };
    }

    return row.isExpanded ? null : { text: folderFor(row).text };
  };

  const decorate = (row: FileTreeVisibleRow): FileTreeRowDecoration | null => {
    if (row.kind === 'directory') {
      return decorateFolder(row);
    }

    const file = fileAt(row.path);

    return file ? decorateFile(describeFile(row, file).text, file.status, iconFor(row)) : null;
  };

  /** The exact path of a folder. When its row shows another one, a file in it knows. */
  const folderOf = ({ path }: FileTreeVisibleRow) => {
    const drawn = folderPath(path, headingsAbove(shown().grouped));
    const inside = rows().inexact.find((row) => row.startsWith(path));
    const file = inside === undefined ? undefined : fileAt(inside);
    const depth = drawn.split('/').length - 1;

    return file ? file.path.split('/').slice(0, depth).join('/') + '/' : drawn;
  };

  const about = (row: FileTreeVisibleRow) => {
    if (isHeading(row)) {
      const { words } = folderFor(row);
      const note = sectionOf(row)?.note;

      const said = note === undefined ? words : words + ' · ' + note;

      return { ...tip(row.name, said + newsFor(row)), ...menuForHeading(row.path) };
    }

    if (row.kind === 'directory') {
      const news = newsFor(row);
      const said = row.isExpanded ? {} : tip(row.name, folderFor(row).words + news);

      return { ...said, ...menuForFolder(folderOf(row)) };
    }

    const file = fileAt(row.path);

    if (!file) {
      return {};
    }

    const index = rows().indices.get(row.path);
    const menu = menuFor('file', index);

    return { ...tip(file.shownPath ?? file.path, describeFile(row, file).words), ...menu };
  };

  const attributes = (row: FileTreeVisibleRow) => ({
    'data-heading': flag(isHeading(row)),
    'data-hides-current': flag(hidesCurrent(row)),
    'data-selected': flag(isSelected(row)),
    ...progressOf(row),
    'data-button': buttonOn(row) && row.path.slice(0, -1),
    'data-noted': flag(sectionOf(row)?.note !== undefined),
    'data-outside': flag(isOutside(row)),
    'data-commented': flag(hasComments(row)),
    'data-beside': rows().beside.get(row.path),
    'data-kind': row.kind === 'file' ? fileAt(row.path)?.kind : undefined,
    ...about(row),
    // Below the row, it would cover the rows that the reader goes to next.
    'data-tip-side': 'right',
  });

  return { decorate, attributes, actionOf, canClear };
};
