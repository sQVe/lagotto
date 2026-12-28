/// <reference types="vite-plus/client" />
import type { Example } from '../../src/kit/example.ts';

interface ExampleFile {
  readonly examples: readonly Example[];
}

export interface Component {
  readonly name: string;
  readonly examples: readonly Example[];
}

const kitFiles = import.meta.glob<ExampleFile>('../../src/kit/**/*.cases.ts', { eager: true });
const uiFiles = import.meta.glob<ExampleFile>('../../src/ui/**/*.cases.ts', { eager: true });

const componentsIn = (files: Readonly<Record<string, ExampleFile>>) =>
  Object.values(files)
    .map(({ examples }): Component => {
      const [name = ''] = examples[0]?.name.split('/') ?? [];

      return { name, examples };
    })
    .toSorted((a, b) => a.name.localeCompare(b.name));

export const groups: readonly {
  readonly name: string;
  readonly components: readonly Component[];
}[] = [
  { name: 'Kit', components: componentsIn(kitFiles) },
  { name: 'Review', components: componentsIn(uiFiles) },
].filter(({ components }) => components.length > 0);
