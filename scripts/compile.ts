import { build } from 'vite-plus';

const compile = async (
  folder: string,
  entry: string,
  output: { readonly format: 'es' | 'cjs'; readonly entryFileNames: string },
) => {
  await build({
    configFile: false,
    logLevel: 'warn',
    // Reading the many files of the packages takes longer than all else before the window opens. A
    // grammar is found from the files of its package, so that one stays there.
    ssr: { noExternal: true, external: ['electron', '@vscode/tree-sitter-wasm'] },
    build: {
      ssr: 'src/app/' + entry + '.ts',
      outDir: folder,
      emptyOutDir: false,
      copyPublicDir: false,
      rolldownOptions: { output },
    },
  });
};

/** Builds what Electron runs outside the page. */
export const compileProcesses = async (folder: string): Promise<void> => {
  await compile(folder, 'main', { format: 'es', entryFileNames: 'main.mjs' });
  await compile(folder, 'hostProcess', { format: 'es', entryFileNames: 'hostProcess.mjs' });
  await compile(folder, 'preload', { format: 'cjs', entryFileNames: 'preload.cjs' });
};
