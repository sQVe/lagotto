import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { expect } from 'vitest';

import { codeLinks } from './codeLinks.ts';

type Files = Readonly<Record<string, string>>;

const sourcesOf = (texts: Files) => {
  const files = new Map(Object.entries(texts));

  return {
    has: (name: string) => files.has(name),
    read: (name: string) => Effect.succeed(files.get(name) ?? ''),
    prepare: () => Effect.void,
    containing: (parts: readonly string[]) =>
      Effect.sync(() =>
        Array.from(files.keys()).filter((name) =>
          parts.some((part) => (files.get(name) ?? '').includes(part)),
        ),
      ),
    countOthers: () => Effect.succeed(0),
  };
};

/** Says who leads to the name at the caret `‸`, in files that were `before` and the marked ones. */
const lead = Effect.fn('lead')(function* (before: Files, marked: Files) {
  const [path = '', text = ''] =
    Object.entries(marked).find(([, file]) => file.includes('‸')) ?? [];

  const lines = text.slice(0, text.indexOf('‸')).split('\n');

  const old = yield* codeLinks(sourcesOf(before));

  const { find } = yield* codeLinks({
    ...sourcesOf({ ...before, ...marked, [path]: text.replace('‸', '') }),
    compared: {
      has: (file, names) =>
        file in before && names !== undefined
          ? old.declares(file, names)
          : Effect.succeed(file in before),
      order: (a, b) =>
        Number(a.path > b.path) - Number(a.path < b.path) || a.line - b.line || a.start - b.start,
    },
  });

  const found = yield* find(path, lines.length, lines.at(-1)?.length ?? 0);

  return (
    found?.callers && {
      ...found.callers,
      steps: found.callers.steps.map(
        ({ name, path: file, line, isNew }) => `${isNew ? 'new' : 'old'} ${name} ${file}:${line}`,
      ),
    }
  );
});

const main = { 'main.ts': 'export const main = () => {\n  start();\n};' };

it.effect('goes from caller to caller until one that was there before', () =>
  Effect.gen(function* () {
    const callers = yield* lead(main, {
      'typo.ts':
        'export const ‸hasTypo = () => true;\nconst fits = () => hasTypo();\nexport const weigh = () => fits();',
      'main.ts':
        "import { weigh } from './typo';\nexport const main = () => {\n  start([1].map(() => weigh()));\n};",
    });

    expect(callers).toEqual({
      steps: ['new fits typo.ts:2', 'new weigh typo.ts:3', 'old main main.ts:3'],
    });
  }),
);

it.effect('adds nothing when a function from before uses the name, or has it', () =>
  Effect.gen(function* () {
    const direct = yield* lead(main, {
      'add.ts': 'export const ‸add = () => 1;\nexport const other = () => add();',
      'main.ts': "import { add } from './add';\nexport const main = () => add();",
    });

    const old = yield* lead(main, {
      'main.ts': 'export const ‸main = () => 2;\nconst next = () => main();',
    });

    const inside = yield* lead(main, {
      'add.ts': 'export const add = () => {\n  const ‸one = 1;\n  return () => one;\n};',
    });

    expect([direct, old, inside]).toEqual([undefined, undefined, undefined]);
  }),
);

it.effect('takes the way with the fewest steps, and the first in the review of two', () =>
  Effect.gen(function* () {
    const before = { 'a.ts': 'export const a = 1;', 'b.ts': 'export const b = 1;' };
    const far = 'const far = () => add();\nconst farther = () => far();\n';

    const callers = yield* lead(before, {
      'add.ts': `export const ‸add = () => 1;\n${far}export const near = () => add();\nexport const also = () => add();`,
      'a.ts': "import { also } from './add';\nexport const a = also();",
      'b.ts': "import { near } from './add';\nexport const b = near();",
    });

    expect(callers?.steps).toEqual(['new also add.ts:5', 'old a a.ts:2']);
  }),
);

it.effect('says that only tests or nothing uses a new name, only when that is sure', () =>
  Effect.gen(function* () {
    const add = { 'add.ts': 'const ‸add = (): number => add();\nexport { add };' };
    const test = { 'add.test.ts': "import { add } from './add';\ntest(add());" };

    const callersWith = (files: Files) => lead(main, { ...add, ...files });

    expect(yield* callersWith({})).toEqual({ only: 'nothing', steps: [] });
    expect(yield* callersWith(test)).toEqual({ only: 'tests', steps: [] });

    expect(yield* callersWith({ ...test, 'index.ts': "export { add } from './add';" })).toBe(
      undefined,
    );

    expect(yield* callersWith({ ...test, 'other.ts': 'math.add();' })).toEqual({
      lost: 'add',
      steps: [],
    });
  }),
);

it.effect('says that only new code uses a name when no way leads to code from before', () =>
  Effect.gen(function* () {
    const callers = yield* lead(main, {
      'add.ts':
        'export const ‸add = () => 1;\nconst twice = () => add() + thrice();\nconst thrice = () => twice();',
      'run.ts': "import { add } from './add';\nadd();",
    });

    expect(callers).toEqual({ only: 'new', steps: [] });
  }),
);

const shop = (method: string) => `import { add } from './add';\nexport class Shop {\n${method}\n}`;

it.effect('stops at a method, which other code reaches through an object', () =>
  Effect.gen(function* () {
    const add = { 'add.ts': 'export const ‸add = () => 1;' };
    const sum = { 'shop.ts': shop('  sum() { return add(); }') };
    const field = { 'shop.ts': shop('  sum = (/* all */ () => add());') };
    const made = { 'shop.ts': shop('  constructor() { add(); }') };

    const using = {
      'main.ts': "import { Shop } from './shop';\nexport const main = () => new Shop();",
    };

    expect(yield* lead(main, { ...add, ...sum, ...using })).toEqual({
      steps: ['new Shop.sum shop.ts:3'],
      lost: 'Shop.sum',
    });

    expect((yield* lead(main, { ...add, ...made, ...using }))?.steps).toEqual([
      'new Shop shop.ts:3',
      'old main main.ts:2',
    ]);

    // The class was there before this method.
    for (const method of [sum, field]) {
      expect(yield* lead({ ...main, 'shop.ts': shop('') }, { ...add, ...method })).toMatchObject({
        lost: 'Shop.sum',
      });
    }
  }),
);

it.effect('follows defaults and several names of one declaration', () =>
  Effect.gen(function* () {
    const callers = yield* lead(main, {
      'add.ts': 'export const ‸add = () => 1;',
      'pair.ts': "import { add } from './add';\nexport const { one, two } = make(add);",
      'wrap.ts': "import { two } from './pair';\nexport default () => two;",
      'main.ts': "import wrap from './wrap';\nexport const main = () => wrap();",
    });

    expect(callers?.steps).toEqual([
      'new one, two pair.ts:2',
      'new default wrap.ts:2',
      'old main main.ts:2',
    ]);
  }),
);

it.effect('calls nothing new when it cannot read the file from before', () =>
  Effect.gen(function* () {
    const broken = { 'add.ts': 'export const other = (;\n' };
    const add = 'export const ‸add = () => 1;\nexport const more = () => add();';

    expect(yield* lead(broken, { 'add.ts': add })).toBeUndefined();
  }),
);

it.effect('claims nothing of a module that other code takes whole', () =>
  Effect.gen(function* () {
    const add = { 'add.ts': 'export const ‸add = () => 1;' };
    const test = { 'add.test.ts': "import { add } from './add';\nadd();" };
    const lost = { lost: 'add', steps: [] };

    for (const text of [
      "import * as all from './add';\nconst key = 'a' + 'dd';\nall[key]();",
      "const all = await import('./add');\nconst { add } = all;",
      "export * from './add';",
      "const all = require('./add');",
      "import(/* webpackChunkName: 'a' */ './add').then((all) => all[key]());",
      "import /* now */ (\n  // All of it.\n  './add'\n).then((all) => all[key]());",
      "import * as all from '@/add';",
      "import * as/* all */every from './add';",
      "import * as \\u0061ll from './add';",
    ]) {
      expect(yield* lead(main, { ...add, 'use.ts': text })).toEqual(lost);
      expect(yield* lead(main, { ...add, ...test, 'use.ts': text })).toEqual(lost);
    }

    expect(
      yield* lead(main, { ...add, 'use.ts': "import(/* one */ path);\n/* two */ './add';" }),
    ).toEqual({ only: 'nothing', steps: [] });

    const twice = { 'twice.ts': "import { add } from './add';\nexport const twice = () => add();" };
    const lazy = { 'use.ts': "import('./twice');" };

    expect(yield* lead(main, { ...add, ...twice })).toEqual({ only: 'new', steps: [] });
    expect(yield* lead(main, { ...add, ...twice, ...lazy })).toEqual(lost);

    const again = {
      'again.ts': "export { twice } from './twice';",
      'index.ts': "import { twice } from './again';\nexport { twice as both };",
    };

    const whole = { 'use.ts': "import * as all from './index';\nall[key]();" };

    expect(yield* lead(main, { ...add, ...twice, ...again })).toEqual({ only: 'new', steps: [] });
    expect(yield* lead(main, { ...add, ...twice, ...again, ...whole })).toEqual(lost);

    expect(yield* lead(main, { ...add, 'use.ts': "import * as all from './other/add';" })).toEqual({
      only: 'nothing',
      steps: [],
    });
  }),
);

const using = (code: string) => ({
  'main.ts': `import { shop } from './add';\nexport const main = () => ${code};`,
});

it.effect('follows a function in an object only to code that can take it', () =>
  Effect.gen(function* () {
    const files = {
      'add.ts':
        'const ‸add = () => 1;\nexport const shop = { run: () => add(), other() { return 2; } };',
    };

    expect((yield* lead(main, { ...files, ...using('shop.run()') }))?.steps).toEqual([
      'new shop.run add.ts:2',
      'old main main.ts:2',
    ]);

    expect((yield* lead(main, { ...files, ...using('start(shop)') }))?.steps).toHaveLength(2);

    expect(yield* lead(main, { ...files, ...using('shop.other()') })).toMatchObject({
      steps: [],
    });
  }),
);

it.effect('follows what an object holds only to code that takes it', () =>
  Effect.gen(function* () {
    const files = {
      'add.ts': 'const ‸add = () => 1;\nexport const shop = { add, sum: [add], size: 2 } as const;',
    };

    expect((yield* lead(main, { ...files, ...using('shop.sum') }))?.steps).toEqual([
      'new shop.sum add.ts:2',
      'old main main.ts:2',
    ]);

    for (const code of [
      'shop\n  .size',
      "shop['size']",
      '(shop).size',
      '{ const { size: one = 1 } = shop; }',
      '{ const { size /* of it */ } = shop!; }',
      "{ const { ['size']: one } = (shop); }",
      '{ let size; ({ size } = shop); }',
      '(({ size } = shop) => size)()',
    ]) {
      expect(yield* lead(main, { ...files, ...using(code) })).toMatchObject({ steps: [] });
    }

    for (const code of [
      'shop[key]',
      '{ const { size, ...rest } = shop; }',
      '{ let { sum } = shop; }',
      "{ const { '\\x73um': one } = shop; }",
      '{ let size; start(({ size } = shop)); }',
      '{ const { \\u0073um: one } = shop; }',
    ]) {
      expect((yield* lead(main, { ...files, ...using(code) }))?.steps).toHaveLength(2);
    }

    expect(yield* lead(main, { ...files, ...using('shop.size') })).toEqual({
      only: 'new',
      steps: [],
    });
  }),
);

it.effect('tells properties apart whose keys are numbers or empty', () =>
  Effect.gen(function* () {
    const add = 'const ‸add = () => 1;\nexport const shop = ';

    for (const key of ['404', "''"]) {
      const files = { 'add.ts': `${add}{ ${key}: add, size: 2 };` };

      expect(yield* lead(main, { ...files, ...using('shop.size') })).toMatchObject({ steps: [] });
      expect((yield* lead(main, { ...files, ...using(`shop[${key}]`) }))?.steps).toHaveLength(2);

      const other = { 'add.ts': `${add}{ run: add, ${key}: 2 };` };

      expect(yield* lead(main, { ...other, ...using(`shop[${key}]`) })).toMatchObject({
        steps: [],
      });
    }
  }),
);

it.effect('follows a property that another one uses through the object', () =>
  Effect.gen(function* () {
    for (const key of ['other', '404']) {
      const files = {
        'add.ts': `const ‸add = () => 1;\nexport const shop = { run: add, ${key}() { return this.run(); } };`,
      };

      const callers = yield* lead(main, { ...files, ...using(`shop['${key}']()`) });

      expect(callers?.steps).toEqual(['new shop.run add.ts:2', 'old main main.ts:2']);
    }
  }),
);

it.effect('follows a file that exports a name again, whatever else it says', () =>
  Effect.gen(function* () {
    const folder = "today's";
    const whole = 'import * as all from "./index";\nall[key]();';

    const files = {
      'leaf.ts': 'export const ‸leaf = () => 1;',
      [`${folder}/add.ts`]: "import { leaf } from '../leaf';\nexport const add = () => leaf();",
      'use.ts': whole,
    };

    const again = `export { add } from "./${folder}/add";`;

    for (const text of [again, "export const FROM = 'from';\n" + again]) {
      expect(yield* lead(main, { ...files, 'index.ts': text })).toEqual({
        lost: 'leaf',
        steps: [],
      });
    }

    const odd = {
      '[add].$.ts': 'export const ‸add = () => 1;\nexport const twice = () => add();',
      'index.ts': "export { twice } from './[add].$';",
    };

    expect(yield* lead(main, { ...odd, 'use.ts': whole })).toEqual({ lost: 'add', steps: [] });

    const direct = { ...files, 'use.ts': `import * as all from "./${folder}/add";\nall[key]();` };

    expect(yield* lead(main, direct)).toEqual({ lost: 'leaf', steps: [] });
  }),
);

it.effect('knows an older name that now shares its declaration', () =>
  Effect.gen(function* () {
    const callers = yield* lead(
      { 'pair.ts': 'const { one } = make();' },
      { 'pair.ts': 'const { ‸one, two } = make();\nconst next = () => one;' },
    );

    expect(callers).toBeUndefined();
  }),
);

it.effect('reaches code from before among many new callers', () =>
  Effect.gen(function* () {
    const many = Array.from({ length: 50 }, (_, at) => `export const f${at} = () => add();`);

    const callers = yield* lead(main, {
      'add.ts': ['export const ‸add = () => 1;', ...many].join('\n'),
      'main.ts': "import { f49 } from './add';\nexport const main = () => f49();",
    });

    expect(callers?.steps).toEqual(['new f49 add.ts:51', 'old main main.ts:2']);
  }),
);
