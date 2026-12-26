import { canUseWASM, registerCustomCSSVariableTheme } from '@pierre/diffs';
import { getOrCreateWorkerPoolSingleton } from '@pierre/diffs/worker';
import type { WorkerPoolManager } from '@pierre/diffs/worker';

import shadowStyles from './diffShadow.css?inline';

const name = 'lagotto';
const mainThreadLimit = 32_000;
const astCacheSize = 512;
const minWorkers = 2;
const maxWorkers = 6;

const workerPoolSize = (): number =>
  Math.min(maxWorkers, Math.max(minWorkers, navigator.hardwareConcurrency - 1));

registerCustomCSSVariableTheme(name, {});

const preferredHighlighter = canUseWASM() ? ('highlights' as const) : ('shiki-js' as const);

/** Lagotto marks the changed words itself. */
const lineDiffType = 'none' as const;

export const diffTheme = {
  theme: name,
  unsafeCSS: shadowStyles,
  preferredHighlighter,
  lineDiffType,
};

export const diffWorkerPool = (): WorkerPoolManager | undefined => {
  if (typeof Worker === 'undefined') {
    return undefined;
  }

  return getOrCreateWorkerPoolSingleton({
    poolOptions: {
      workerFactory: () =>
        new Worker(new URL('@pierre/diffs/worker/worker.js', import.meta.url), {
          type: 'module',
        }),
      poolSize: workerPoolSize(),
      totalASTLRUCacheSize: astCacheSize,
      mainThreadMaxCharacters: mainThreadLimit,
    },
    highlighterOptions: {
      theme: name,
      preferredHighlighter,
      lineDiffType,
    },
  });
};
