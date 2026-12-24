import { findFiles } from '../../core/findFiles.ts';
import { icons } from '../../kit/icons/icons.ts';
import type { PaletteGroup } from '../../kit/overlays/commandPalette.ts';

interface PickedFrom {
  readonly files: readonly { readonly path: string; readonly from?: string }[];
  readonly order: readonly number[];
  readonly listed: readonly number[];
  readonly selected: number;
  /** The files last jumped from, the newest first. */
  readonly recent: readonly number[];
}

/** The files to go to. Nothing typed starts with the last ones, so that Enter goes back. */
export const listFiles = <M>(
  { files, order, listed, selected, recent }: PickedFrom,
  query: string,
  pick: (index: number) => M,
): readonly PaletteGroup<M>[] => {
  const shown = new Set(listed);

  const describe = ({ index, marks }: { index: number; marks: readonly number[] }) => {
    const { path = '' } = files[index] ?? {};
    const letters = Array.from(path);
    const start = letters.lastIndexOf('/') + 1;

    return {
      label: path,
      name: letters.slice(start).join(''),
      note: letters.slice(0, Math.max(0, start - 1)).join(''),
      marks: {
        name: marks.filter((mark) => mark >= start).map((mark) => mark - start),
        note: marks.filter((mark) => mark < start - 1),
      },
      icon: icons.file,
      detail: shown.has(index) ? undefined : 'Hidden',
      current: index === selected && shown.has(index),
      message: pick(index),
    };
  };

  if (query.trim() !== '') {
    return [{ name: 'Files', commands: findFiles(files, order, query).map(describe) }];
  }

  const last = recent.filter((index) => index !== selected);
  const others = order.filter((index) => !last.includes(index));
  const unmarked = (index: number) => describe({ index, marks: [] });

  return [
    { name: 'Recent', commands: last.map(unmarked) },
    { name: 'All files', commands: others.map(unmarked) },
  ];
};
