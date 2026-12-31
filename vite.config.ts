import { effectUi, format, lint, vitest } from '@sqve/stomme-style';
import { uiLibrary } from '@sqve/stomme-ui-library/vite';
import { defineConfig } from 'vite-plus';
import { configDefaults } from 'vite-plus/test/config';

export default defineConfig({
  plugins: [
    uiLibrary({
      title: 'Lagotto',
      examples: { Kit: 'src/kit/**/*.cases.ts', Review: 'src/ui/**/*.cases.ts' },
      styles: ['src/app/renderer.css', 'tools/uiLibrary/examples.css'],
      tokens: ['src/kit/style/tokens.css', 'src/kit/style/theme.css'],
      setup: 'tools/uiLibrary/setUp.ts',
      // The file header says "12 lines added" where it shows "+12".
      skippedAxeRules: ['label-content-name-mismatch'],
    }),
  ],
  lint: {
    extends: [lint, effectUi, vitest],
    ignorePatterns: ['mods/**/main.js', 'mods/**/gpui-kit.d.ts'],
    overrides: [
      {
        // Without `execCommand`, undo and redo in a field give the wrong text after a deletion.
        files: ['src/kit/keyboard/terminalKeys.ts'],
        rules: { 'typescript/no-deprecated': 'off' },
      },
    ],
  },
  fmt: {
    ...format,
    ignorePatterns: [
      'pnpm-lock.yaml',
      'package.json',
      'AGENTS.md',
      'docs/stomme/**',
      'mods/**/main.js',
      'mods/**/gpui-kit.d.ts',
    ],
  },
  // Only a worker imports it, so the dev server would find it late and drop the first comparisons.
  optimizeDeps: { include: ['vscode-diff'] },
  test: {
    include: [
      'src/**/*.test.ts',
      'tests/**/*.test.ts',
      'mods/**/*.test.ts',
      'scripts/**/*.test.ts',
      'tools/**/*.test.ts',
    ],
    exclude: [...configDefaults.exclude, 'tests/**/*.browser.integration.test.ts'],
    // Many tests start Git dozens of times, which takes more than 5 seconds on a busy machine.
    testTimeout: 60_000,
  },
});
