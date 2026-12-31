import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { openLibrary } from '@sqve/stomme-ui-library/browser';
import { Effect } from 'effect';

/** Room for about five letters and the dots. */
const readableName = 50;

const rightOf = (box: { readonly x: number; readonly width: number } | null) =>
  box ? box.x + box.width : Number.NaN;

it.live('keeps the name and the counts of a file readable beside every label', () =>
  Effect.gen(function* () {
    const { open } = yield* openLibrary();

    for (const width of ['280', '326', '420']) {
      const page = yield* open({ example: 'FileHeader/crowded', width });

      yield* Effect.promise(async () => {
        const name = await page.locator('.fileName').boundingBox();
        const button = await page.locator('.fileHeader').boundingBox();
        const counts = await page.locator('.fileCounts').boundingBox();
        const last = await page.locator('.fileWhitespace').boundingBox();
        const bar = await page.locator('.fileBar').boundingBox();

        expect(bar?.width, `${width} pixels wide`).toBe(Number(width));
        expect(name?.width).toBeGreaterThan(readableName);
        expect(rightOf(counts)).toBeLessThanOrEqual(rightOf(button));
        expect(rightOf(last)).toBeLessThanOrEqual(rightOf(bar));
      });
    }
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
