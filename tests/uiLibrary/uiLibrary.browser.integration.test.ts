import { expect, it } from '@effect/vitest';
import axe from 'axe-core';
import { Config, Effect, Option } from 'effect';
import { chromium } from 'playwright-core';
import type { Page } from 'playwright-core';
import { createServer } from 'vite-plus';

import { groups } from '../../tools/uiLibrary/examples.ts';

type Scheme = 'light' | 'dark';

const components = groups.flatMap((group) => group.components);

/** How a person opens the part of a component that the page shows closed. */
const openings: Readonly<Record<string, (page: Page) => Promise<void>>> = {
  Dialog: (page) => page.getByRole('button', { name: 'Open the dialog' }).click(),
  OptionMenu: (page) => page.getByRole('button', { name: 'View, Automatic' }).click(),
  ContextMenu: (page) => page.getByText('src/app/main.ts').click({ button: 'right' }),
};

const overlay = 'dialog[open], [role="menu"]';
/** Room for about five letters and the dots. */
const readableName = 50;

const rightOf = (box: { readonly x: number; readonly width: number } | null) =>
  box ? box.x + box.width : Number.NaN;

const lightBackground = 'rgb(252, 251, 247)';

const server = Effect.acquireRelease(
  Effect.promise(async () => {
    const created = await createServer({
      server: { host: '127.0.0.1', port: 0 },
      logLevel: 'error',
    });

    return created.listen();
  }),
  (running) => Effect.promise(() => running.close()),
);

const browser = Effect.gen(function* () {
  const path = yield* Config.option(Config.String('CHROMIUM_PATH'));

  // Without a path, Playwright looks for an installed Google Chrome.
  const options = Option.match(path, {
    onNone: () => ({ channel: 'chrome' }),
    onSome: (executablePath) => ({ executablePath }),
  });

  return yield* Effect.acquireRelease(
    Effect.promise(() => chromium.launch(options)),
    (launched) => Effect.promise(() => launched.close()),
  );
});

/** Opens pages of the library, each in a browser context of its own. */
const library = Effect.gen(function* () {
  const { resolvedUrls } = yield* server;
  const launched = yield* browser;
  const address = `${resolvedUrls?.local[0] ?? ''}tools/uiLibrary/`;

  return Effect.fnUntraced(function* (component: string, colorScheme: Scheme) {
    const context = yield* Effect.acquireRelease(
      Effect.promise(() =>
        launched.newContext({ colorScheme, viewport: { width: 1366, height: 768 } }),
      ),
      (used) => Effect.promise(() => used.close()),
    );

    return yield* Effect.promise(async () => {
      const page = await context.newPage();
      const errors: string[] = [];

      page.on('pageerror', ({ message }) => errors.push(message));

      page.on('console', (message) => {
        if (message.type() === 'error') {
          errors.push(message.text());
        }
      });

      await page.goto(`${address}?component=${component}`);
      await page.locator('#library[data-library]').waitFor();

      return { page, errors };
    });
  });
});

/** Waits until an open part has its final colors, because half of a fade has too little contrast. */
const fadedIn = async (page: Page) => {
  const part = page.locator(overlay).first();

  await part.waitFor();

  await part.evaluate(async (element) => {
    const fades = element.getAnimations().map(async ({ finished }) => finished);

    await Promise.all(fades);
  });
};

const accessibilityFaults = async (page: Page, where: string) => {
  await page.addScriptTag({ content: axe.source });

  return page.evaluate(async (within) => {
    const { axe: checker } = globalThis as unknown as { axe: typeof axe };

    const { violations } = await checker.run(within, {
      rules: {
        // The page repeats a component, so its region appears once for each state.
        'landmark-unique': { enabled: false },
        // The file header says "12 lines added" where it shows "+12".
        'label-content-name-mismatch': { enabled: false },
      },
    });

    return violations.flatMap(({ help, nodes }) => nodes.map(({ html }) => `${help}: ${html}`));
  }, where);
};

it.live.each(['light', 'dark'] as const)(
  'draws every example in %s without errors or accessibility faults',
  (scheme) =>
    Effect.gen(function* () {
      const open = yield* library;

      const problems = yield* Effect.forEach(
        components,
        ({ name, examples }) =>
          Effect.gen(function* () {
            const { page, errors } = yield* open(name, scheme);

            return yield* Effect.promise(async () => {
              const rows = await page
                .locator('.libraryRow')
                .evaluateAll((all) => all.map((row) => row.getAttribute('data-example')));

              expect(rows).toEqual(examples.map((example) => example.name));

              const found = [
                ...(await page.locator('.libraryProblem').allTextContents()),
                ...(await accessibilityFaults(page, '.libraryBox')),
              ];

              const openPart = openings[name];

              if (openPart) {
                await openPart(page);
                await fadedIn(page);
                found.push(...(await accessibilityFaults(page, overlay)));
              }

              return found.concat(errors).map((problem) => `${name}: ${problem}`);
            });
          }).pipe(Effect.scoped),
        { concurrency: 3 },
      );

      expect(components).not.toEqual([]);
      expect(problems.flat()).toEqual([]);
    }).pipe(Effect.scoped),
);

it.live('keeps what a person picks in an example until Reset', () =>
  Effect.gen(function* () {
    const open = yield* library;
    const { page } = yield* open('OptionMenu', 'light');

    yield* Effect.promise(async () => {
      const reset = page.getByRole('button', { name: 'Reset', exact: true });

      expect(await reset.isVisible()).toBe(false);

      await page.getByRole('button', { name: 'View, Automatic' }).click();
      await page.getByRole('menuitemradio', { name: 'Unified' }).click();
      await page.getByRole('button', { name: 'View, Unified' }).waitFor();

      await reset.click();
      await page.getByRole('button', { name: 'View, Automatic' }).waitFor();
      await reset.waitFor({ state: 'hidden' });
    });
  }).pipe(Effect.scoped),
);

it.live('offers Reset after a press that draws the part anew', () =>
  Effect.gen(function* () {
    const open = yield* library;
    const { page } = yield* open('FileHeader', 'light');

    yield* Effect.promise(async () => {
      const row = page.getByRole('region', { name: 'File header, Whitespace' });

      await row.getByRole('button', { name: 'Show whitespace changes in this file' }).click();
      await row.getByRole('button', { name: 'Hide whitespace changes in this file' }).waitFor();
      await row.getByRole('button', { name: 'Reset', exact: true }).click();
      await row.getByRole('button', { name: 'Show whitespace changes in this file' }).waitFor();
    });
  }).pipe(Effect.scoped),
);

it.live.each([280, 326, 420])(
  'keeps the name and the counts of a file readable beside every label, %i pixels wide',
  (width) =>
    Effect.gen(function* () {
      const open = yield* library;
      const { page } = yield* open('FileHeader', 'light');

      yield* Effect.promise(async () => {
        const row = page.getByRole('region', { name: 'File header, Crowded' });

        await row.locator('.fileExtent').evaluate((element, wide) => {
          element.style.width = `${wide}px`;
        }, width);

        const name = await row.locator('.fileName').boundingBox();
        const button = await row.locator('.fileHeader').boundingBox();
        const counts = await row.locator('.fileCounts').boundingBox();
        const last = await row.locator('.fileWhitespace').boundingBox();
        const bar = await row.locator('.fileBar').boundingBox();

        expect(name?.width).toBeGreaterThan(readableName);
        expect(rightOf(counts)).toBeLessThanOrEqual(rightOf(button));
        expect(rightOf(last)).toBeLessThanOrEqual(rightOf(bar));
      });
    }).pipe(Effect.scoped),
);

it.live('resets every example that was changed', () =>
  Effect.gen(function* () {
    const open = yield* library;
    const { page } = yield* open('Comment', 'light');

    yield* Effect.promise(async () => {
      const fields = page.locator('.cm-content');
      const before = await fields.allTextContents();

      await fields.nth(0).click();
      await page.keyboard.type('First');
      await fields.nth(2).click();
      await page.keyboard.type('Second');
      expect(await fields.allTextContents()).not.toEqual(before);

      const resetAll = page.getByRole('button', { name: 'Reset all' });

      await resetAll.click();
      await resetAll.waitFor({ state: 'hidden' });
      await expect.poll(() => fields.allTextContents()).toEqual(before);
    });
  }).pipe(Effect.scoped),
);

it.live('offers Reset after a change by keyboard, and not after a click beside the part', () =>
  Effect.gen(function* () {
    const open = yield* library;
    const { page } = yield* open('NumberField', 'light');

    yield* Effect.promise(async () => {
      const row = page.locator('.libraryRow').first();
      const reset = row.getByRole('button', { name: 'Reset', exact: true });

      await row.locator('.libraryStage').click({ position: { x: 4, y: 4 } });
      expect(await reset.isVisible()).toBe(false);

      await row.getByRole('textbox').focus();
      await page.keyboard.press('ArrowUp');
      await reset.waitFor();
    });
  }).pipe(Effect.scoped),
);

it.live('keeps a changed example when a person picks another theme', () =>
  Effect.gen(function* () {
    const open = yield* library;
    const { page } = yield* open('Comment', 'dark');

    const background = () =>
      page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);

    yield* Effect.promise(async () => {
      const field = page.locator('.cm-content').first();

      await field.click();
      await page.keyboard.type('Draft');
      expect(await background()).not.toBe(lightBackground);

      await page.getByRole('button', { name: 'Light' }).click();
      await page.locator('button[aria-pressed="true"]', { hasText: 'Light' }).waitFor();
      await expect.poll(background).toBe(lightBackground);
      expect(await field.textContent()).toContain('Draft');
    });
  }).pipe(Effect.scoped),
);
