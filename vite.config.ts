import { effectUi, format, lint, vitest } from '@sqve/stomme-style';
import { defineConfig } from 'vite-plus';

export default defineConfig({
  lint: {
    extends: [lint, effectUi, vitest],
    ignorePatterns: ['mods/**/main.js', 'mods/**/gpui-kit.d.ts'],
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
  test: {
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts', 'mods/**/*.test.ts'],
  },
});
