import { it } from '@effect/vitest';
import { Effect, Latch } from 'effect';
import { expect } from 'vitest';

import { codeLinks } from './codeLinks.ts';

type Files = Readonly<Record<string, string>>;

/** Finds what the name at the caret `‸` leads to. Each answer has the path, the line and the start. */
const follow = Effect.fn('follow')(function* (marked: Files) {
  const written = Object.entries(marked);
  const unmarked = written.map(([name, file]) => [name, file.replace('‸', '')] as const);
  const files = new Map(unmarked);
  const [path = '', text = ''] = written.find(([, file]) => file.includes('‸')) ?? [];

  const before = text.slice(0, text.indexOf('‸')).split('\n');

  const { find } = yield* codeLinks({
    has: (name) => files.has(name),
    read: (name) => Effect.succeed(files.get(name) ?? ''),
    prepare: () => Effect.void,
    containing: (texts) =>
      Effect.sync(() =>
        Array.from(files.keys()).filter((name) =>
          texts.some((part) => (files.get(name) ?? '').includes(part)),
        ),
      ),
    countOthers: () => Effect.succeed(0),
  });

  const found = yield* find(path, before.length, before.at(-1)?.length ?? 0);

  if (!found) {
    return undefined;
  }

  const { definitions, uses, unknown, from, tooLong } = found;

  const [defined, used, unsure] = [definitions, uses, unknown].map((places) =>
    places.map((place) => [place.path, place.line, place.start].join(':')),
  );

  return {
    defined,
    used,
    unsure,
    from,
    passedIn: found.passedIn,
    stopped: found.stopped,
    ...(tooLong > 0 && { tooLong }),
  };
});

const definedAt = (files: Files) => Effect.map(follow(files), (found) => found?.defined);

it.effect('leads from a use to the definition in another file, and to the other uses', () =>
  Effect.gen(function* () {
    const found = yield* follow({
      'src/price.ts': 'export const total = 1;\n',
      'src/cart.ts': "import { total } from './price.ts';\nshow(‸total);\n",
      'src/other.ts': '// total\nconst total = "total";\nlog(total, order.total);\n',
    });

    expect(found).toEqual({
      defined: ['src/price.ts:1:13'],
      used: ['src/cart.ts:1:9', 'src/cart.ts:2:5'],
      unsure: ['src/other.ts:3:17'],
      from: undefined,
    });
  }),
);

it.effect('follows new names, star exports and defaults through the files between', () =>
  Effect.gen(function* () {
    const found = yield* follow({
      'a.ts': 'export function ‸load() {}\nexport default load;\n',
      'b.ts': "export { load as read } from './a.js';\n",
      'c.ts': "export * from './b';\n",
      'd.ts': "import { read as get } from './c';\nget();\n",
      'e.ts': "import anything from './a';\nanything();\n",
      'f.ts': "import * as all from './b';\nall.read();\n",
    });

    expect(found?.defined).toEqual(['a.ts:1:16']);
    expect(found?.unsure).toEqual([]);

    expect(found?.used?.toSorted()).toEqual([
      'a.ts:2:15',
      'b.ts:1:17',
      'b.ts:1:9',
      'd.ts:1:17',
      'd.ts:1:9',
      'd.ts:2:0',
      'e.ts:1:7',
      'e.ts:2:0',
      'f.ts:2:4',
    ]);
  }),
);

it.effect(
  'lists unresolved default imports and re-exports with a matching file name as uncertain',
  () =>
    Effect.gen(function* () {
      const found = yield* follow({
        'src/kit.ts': 'export default function ‸render() {}',
        'app.ts': "import view from '@/kit';\nview();",
        'other.ts': "import { default as draw } from '@/kit.js';",
        'pass.ts': "export { default } from '@/kit';",
        'skip.ts': "import widget from 'toolkit';",
      });

      expect(found?.used).toEqual([]);

      expect(found?.unsure).toEqual([
        'app.ts:1:7',
        'app.ts:2:0',
        'other.ts:1:20',
        'other.ts:1:9',
        'pass.ts:1:9',
      ]);
    }),
);

it.effect('finds possible imports even before reading the default re-export', () =>
  Effect.gen(function* () {
    const base = { 'base.ts': 'export function ‸render() {}' };
    const app = { 'app.ts': "import v from '@/kit'; v(); // render" };
    const kit = { 'kit.ts': "export { render as default } from './base';" };

    for (const files of [
      { ...base, ...app, ...kit },
      { ...base, ...kit, ...app },
    ]) {
      const found = yield* follow(files);

      expect(found?.unsure).toEqual(['app.ts:1:7', 'app.ts:1:23']);
    }
  }),
);

it.effect('distinguishes possible aliases from bare package names', () =>
  Effect.gen(function* () {
    const found = yield* follow({
      'react.ts': 'export default function ‸render() {}',
      'app.ts': "import React from 'react'; React();",
      'same.ts': "import render from 'react'; render();",
      'node.ts': "import render from 'node:path'; render();",
    });

    expect(found?.unsure).toEqual([]);

    for (const from of ['@/kit', '~/kit', '#kit', 'src/kit', '@app/kit']) {
      const alias = yield* follow({
        'kit.ts': 'export default function ‸render() {}',
        'app.ts': `import v from '${from}';`,
      });

      expect(alias?.unsure).toEqual(['app.ts:1:7']);
    }
  }),
);

it.effect('finds a default that is imported from a folder', () =>
  Effect.gen(function* () {
    const found = yield* follow({
      'kit/index.ts': 'export ‸default { on: true };\n',
      'kit/button.ts': "import kit from '.';\n",
      'app.ts': "import settings from './kit';\n",
    });

    // The word itself is no name, so the search starts from an import of it.
    expect(found).toBeUndefined();

    const imported = yield* follow({
      'kit/index.ts': 'export default { on: true };\n',
      'kit/button.ts': "import kit from '.';\n",
      'app.ts': "import ‸settings from './kit';\n",
    });

    expect(imported?.defined).toEqual(['kit/index.ts:1:7']);
    expect(imported?.used?.toSorted()).toEqual(['app.ts:1:7', 'kit/button.ts:1:7']);
  }),
);

it.effect('stops at the import of a module that is not in the repository', () =>
  Effect.gen(function* () {
    const found = yield* follow({
      'a.ts': "import { map } from 'effect';\n‸map();\n",
      'b.ts': "import { map } from 'effect';\n",
    });

    expect(found).toEqual({
      defined: ['a.ts:1:9'],
      used: ['a.ts:2:0'],
      unsure: ['b.ts:1:9'],
      from: 'effect',
    });
  }),
);

it.effect('reads a parameter decorator outside the scope of the parameters', () =>
  Effect.gen(function* () {
    const found = yield* follow({
      'app.ts': 'function tag() {}\nclass Box { foo(@‸tag tag: string) { return tag; } }',
    });

    expect(found?.defined).toEqual(['app.ts:1:9']);
    expect(found?.used).toEqual(['app.ts:2:17']);
  }),
);

it.effect('keeps a name inside its scope', () =>
  Effect.gen(function* () {
    const inner = 'const a = 1;\nfunction f(a: number) {\n  return ‸a;\n}\nf(a);\n';
    const outer = 'const a = 1;\nfunction f(b: number) {\n  { const a = 2; }\n  return ‸a;\n}\n';
    const hoisted = 'function f() {\n  ‸a;\n  if (x) { var a = 1; }\n}\n';
    const fallback = 'const b = 1;\nfunction f(a = ‸b) { var b = 2; }\n';
    const loop = 'const k = [];\nfor (const k of ‸k) {}\n';
    const named = 'const f = 1;\nconst g = function f() {};\n‸f;\n';

    expect(yield* definedAt({ 'a.ts': inner })).toEqual(['a.ts:2:11']);
    expect(yield* definedAt({ 'a.ts': outer })).toEqual(['a.ts:1:6']);
    expect(yield* definedAt({ 'a.ts': hoisted })).toEqual(['a.ts:3:15']);
    expect(yield* definedAt({ 'a.ts': fallback })).toEqual(['a.ts:1:6']);
    expect(yield* definedAt({ 'a.ts': loop })).toEqual(['a.ts:2:11']);
    expect(yield* definedAt({ 'a.ts': named })).toEqual(['a.ts:1:6']);
  }),
);

it.effect('tells types from values of the same name', () =>
  Effect.gen(function* () {
    const both = 'const Id = 1;\ntype Id = string;\nlet a: ‸Id;\n';
    const hidden = 'type T = 1;\nfunction f(T: number): ‸T {}\n';
    const inferred = 'type U = 1;\ntype X<T> = T extends (infer U)[] ? U : ‸U;\n';
    const whole = "import * as Iterable from './b';\nlet a: ‸Iterable<string>;\n";

    expect(yield* definedAt({ 'a.ts': both })).toEqual(['a.ts:1:6', 'a.ts:2:5']);
    expect(yield* definedAt({ 'a.ts': hidden })).toEqual(['a.ts:1:5']);
    expect(yield* definedAt({ 'a.ts': inferred })).toEqual(['a.ts:1:5']);
    expect(yield* definedAt({ 'a.ts': whole, 'b.ts': '' })).toEqual([]);
  }),
);

it.effect('never guesses', () =>
  Effect.gen(function* () {
    const twice = {
      'a.ts': "import { x } from './both';\n",
      'both.ts': "export * from './b';\nexport * from './c';\nimport { ‸x } from './both';\n",
      'b.ts': 'export const x = 1;\n',
      'c.ts': 'export const x = 2;\n',
    };

    const member = 'const user = {};\nconst name = 1;\nuser.‸name;\n';
    const broken = 'const a = 1;\nfunction f() {\n  const a = = 2;\n  ‸a;\n}\n';
    const torn = "import { get } from './b';\nconst a = = Map\n  ‸get(1);\n";
    const circle = "export * from './b';\n";

    expect(yield* follow(twice)).toMatchObject({ defined: ['both.ts:3:9'], from: './both' });
    expect(yield* definedAt({ 'a.ts': member })).toEqual([]);
    expect(yield* definedAt({ 'a.ts': broken })).toEqual([]);
    expect(yield* definedAt({ 'a.ts': torn })).toEqual([]);

    expect(
      yield* follow({
        'a.ts': circle,
        'b.ts': "export * from './a';\nimport { ‸y } from './a';\n",
      }),
    ).toMatchObject({ defined: ['b.ts:2:9'], from: './a' });
  }),
);

it.effect('reads JavaScript, JSX and type parameters with a direction', () =>
  Effect.gen(function* () {
    const element = {
      'a.jsx': 'export function Box() {}\nfunction div() {}\n',
      'b.jsx': "import { Box } from './a.jsx';\nconst view = <‸Box><div /></Box>;\n",
    };

    const direction = 'interface Box<in out A> {}\nlet box: ‸Box<string>;\n';

    expect(yield* follow(element)).toMatchObject({
      defined: ['a.jsx:1:16'],
      used: ['b.jsx:1:9', 'b.jsx:2:14', 'b.jsx:2:27'],
    });

    expect(yield* definedAt({ 'a.ts': direction })).toEqual(['a.ts:1:10']);
  }),
);

it.effect('counts characters as the page does, and answers nothing outside a name', () =>
  Effect.gen(function* () {
    expect(yield* follow({ 'a.ts': "const s = '😀', after = 1;\n‸after;\n" })).toMatchObject({
      defined: ['a.ts:1:16'],
    });

    expect(yield* follow({ 'a.ts': 'const a ‸= 1;\n' })).toBeUndefined();
    expect(yield* follow({ 'a.py': '‸a = 1\n' })).toBeUndefined();
  }),
);

it.effect('reads `using`, and a `var` that is also a parameter', () =>
  Effect.gen(function* () {
    const using = 'const c = 1;\nasync function f() {\n  await using c = g();\n  ‸c;\n}\n';
    const parameter = 'function f(‸o) {\n  var o = o || {};\n  return o;\n}\n';

    const inCase = 'const c = 1;\nswitch (c) { case 1: using c /* x */ = g(); ‸c; }\n';

    expect(yield* definedAt({ 'a.ts': using })).toEqual(['a.ts:3:14']);
    expect(yield* definedAt({ 'a.ts': inCase })).toEqual(['a.ts:2:27']);

    expect(yield* follow({ 'a.js': parameter })).toMatchObject({
      defined: ['a.js:1:11', 'a.js:2:6'],
      used: ['a.js:2:10', 'a.js:3:9'],
    });
  }),
);

it.effect('follows a string key on a namespace and leaves a computed key alone', () =>
  Effect.gen(function* () {
    const found = yield* follow({
      'kit.ts': 'export function ‸render() {}',
      'app.ts':
        "import * as kit from './kit';\nkit['render']();\nconst render = 'other'; kit[render]();",
    });

    expect(found?.used).toEqual(['app.ts:2:5']);
    expect(found?.unsure).toEqual([]);
  }),
);

it.effect('lists an imported type in a JSDoc comment as a possible use', () =>
  Effect.gen(function* () {
    const found = yield* follow({
      'kit.ts': 'export interface ‸Options {}',
      'app.js': "/**\n * @param {import('./kit').Options} options\n */\nfunction show(options) {}",
    });

    expect(found?.used).toEqual([]);
    expect(found?.unsure).toEqual(['app.js:2:27']);
  }),
);

it.effect('looks for a namespace before the dot of a type', () =>
  Effect.gen(function* () {
    const node = { 'node.ts': 'export interface Node {}\n' };
    const code = "import * as ts from './node';\nfunction f(ts: ts.Node) {}\n";

    expect(yield* definedAt({ ...node, 'a.ts': code.replace('ts.Node', '‸ts.Node') })).toEqual([
      'a.ts:1:12',
    ]);

    expect(yield* definedAt({ ...node, 'a.ts': code.replace('Node)', '‸Node)') })).toEqual([
      'node.ts:1:17',
    ]);
  }),
);

it.effect('keeps the names of enums, namespaces and static blocks apart from those around', () =>
  Effect.gen(function* () {
    const list = 'const Read = 0;\nenum F { Read = 1, All = ‸Read }\n';
    const parts = 'const x = 1;\nnamespace N { export const x = 2; }\nnamespace N { ‸x; }\n';
    const hidden = 'const x = 1;\nnamespace N { const x = 2; }\nnamespace N { ‸x; }\nexport {};\n';
    const block = 'var x = 1;\nclass A { static { var x = 2; } }\n‸x;\n';

    expect(yield* definedAt({ 'a.ts': list })).toEqual(['a.ts:2:9']);
    expect(yield* definedAt({ 'a.ts': parts })).toEqual(['a.ts:2:27']);
    expect(yield* definedAt({ 'a.ts': hidden })).toEqual([]);
    expect(yield* definedAt({ 'a.ts': block })).toEqual(['a.ts:1:4']);
  }),
);

it.effect('does not choose between an import and a value of the same name', () =>
  Effect.gen(function* () {
    const types = 'export interface User {}\n';
    const both = "import { User } from './types';\nconst User = {};\n‸User;\n";
    const broken = "export * from './types';\nexport const User = = 1;\n";
    const user = "import { ‸User } from './b';\n";

    expect(yield* definedAt({ 'a.ts': both, 'types.ts': types })).toEqual([]);

    // An export with an error in its value still hides that of the other module.
    expect(yield* definedAt({ 'a.ts': user, 'b.ts': broken, 'types.ts': types })).toEqual([
      'b.ts:2:13',
    ]);
  }),
);

it.effect('lists the places that may use a name in a way that it does not follow', () =>
  Effect.gen(function* () {
    const unsure = Effect.fnUntraced(function* (files: Files) {
      const found = yield* follow(files);

      return found?.unsure;
    });

    const load = 'export function ‸load() {}\n';
    const whole = "const { load } = await import('./a');\n";
    const alias = "import { load } from '@/a';\n";
    const common = 'function ‸load() {}\nmodule.exports = { load };\n';
    const required = "const a = require('./a');\na.load();\n";
    const inside = 'export namespace R { export function ‸is() {} }\n';
    const property = 'export class A { constructor(readonly ‸path: string) {} }\n';
    const member = 'enum Kind { ‸Big }\nKind.Big;\n';

    expect(yield* unsure({ 'a.ts': load, 'b.ts': whole })).toEqual(['b.ts:1:8']);
    expect(yield* unsure({ 'a.ts': load, 'b.ts': alias })).toEqual(['b.ts:1:9']);
    expect(yield* unsure({ 'a.js': common, 'b.js': required })).toEqual(['b.js:2:2']);
    expect(yield* unsure({ 'a.ts': inside, 'b.ts': 'R.is();\n' })).toEqual(['b.ts:1:2']);
    expect(yield* unsure({ 'a.ts': property, 'b.ts': 'item.path;\n' })).toEqual(['b.ts:1:5']);
    expect(yield* unsure({ 'a.ts': member })).toEqual(['a.ts:2:5']);

    const held = 'function ‸Content() {}\nexport const Banner = { Content };\nBanner.Content;\n';

    expect(yield* unsure({ 'a.ts': held, 'b.tsx': '<Banner.Content />;\n' })).toEqual([
      'a.ts:3:7',
      'b.tsx:1:8',
    ]);
  }),
);

it.effect('lists the definitions that a name may lead to, as they list that name', () =>
  Effect.gen(function* () {
    const list = 'export enum Status { ‸Paid }\n';
    const sent = "import { Status } from './a';\nshow(Status.‸Paid);\n";
    const property = 'export class A { constructor(readonly ‸path: string) {} }\n';
    const held = 'export const make = () => {\n  const ‸total = 1;\n  return { total };\n};\n';
    const top = 'export const ‸total = 1;\n';

    for (const [definition, use, place] of [
      [list, sent, 'a.ts:1:21'],
      [property, 'item.‸path;\n', 'a.ts:1:38'],
      [held, 'item.‸total;\n', 'a.ts:2:8'],
      [top, 'item.‸total;\n', 'a.ts:1:13'],
      [top, '‸total;\n', 'a.ts:1:13'],
    ] as const) {
      const [line = '', start = ''] = place.split(':').slice(1);
      const asked = yield* follow({ 'a.ts': definition.replace('‸', ''), 'b.ts': use });
      const back = yield* follow({ 'a.ts': definition, 'b.ts': use.replace('‸', '') });

      expect(asked?.defined).toEqual([]);
      expect(asked?.unsure).toContain(['a.ts', line, start].join(':'));
      expect(back?.unsure?.some((at) => at.startsWith('b.ts'))).toBe(true);
    }
  }),
);

it.effect('leaves out a definition that a name cannot lead to', () =>
  Effect.gen(function* () {
    const local = 'export function f(path: string) {\n  const total = path;\n  return total;\n}\n';
    const module = "import * as all from './c';\nall.‸total;\n";

    for (const use of ['item.‸path;\n', 'item.‸total;\n', '‸total;\n']) {
      const found = yield* follow({ 'a.ts': local, 'b.ts': use });

      expect(found?.unsure).toHaveLength(1);
    }

    // It leads to a name of that module, and to no property of another object.
    const found = yield* follow({
      'a.ts':
        'const make = () => {\n  const total = 1;\n  return { total };\n};\nexport { make };\n',
      'b.ts': module,
      'c.ts': 'export {};\n',
    });

    expect(found?.unsure).toEqual(['b.ts:2:4']);
  }),
);

it.effect('leaves out a member of a module that leads elsewhere', () =>
  Effect.gen(function* () {
    const found = yield* follow({
      'a.ts': 'export function ‸load() {}\n',
      'b.ts': 'export function load() {}\n',
      'c.ts': "import * as b from './b';\nb.load();\n",
    });

    expect(found).toMatchObject({ used: [], unsure: [] });
  }),
);

it.effect('follows an assigned export, and a new name for a member of a module', () =>
  Effect.gen(function* () {
    const found = yield* follow({
      'a.ts': 'function ‸load() {}\nexport = load;\n',
      'b.ts': "import other = require('./a');\nother();\n",
    });

    const alias = "import * as X from './x';\nimport W = X.‸w;\n";

    expect(found?.used).toEqual(['a.ts:2:9', 'b.ts:1:7', 'b.ts:2:0']);

    expect(yield* definedAt({ 'x.ts': 'export const w = 2;\n', 'a.ts': alias })).toEqual([
      'x.ts:1:13',
    ]);
  }),
);

it.effect('follows what a file assigns to its exports, by any name', () =>
  Effect.gen(function* () {
    const given = { 'a.js': 'function ‸load() {}\nmodule.exports = load;\n' };
    const typed = { 'a.ts': 'function ‸load() {}\nexport = load;\n' };
    const twice = 'function ‸load() {}\nmodule.exports = load;\nmodule.exports = other;\n';
    const required = "const run = require('./a');\nrun();\n";
    const imported = "import run from './a';\nrun();\n";
    const whole = "import * as run from './a';\nrun();\n";

    for (const [first, code] of [
      [given, required],
      [given, imported],
      [typed, imported],
      [typed, whole],
    ] as const) {
      const found = yield* follow({ ...first, 'b.ts': code });

      expect(found?.used).toContain('b.ts:2:0');
      expect(found?.unsure).toEqual([]);
    }

    expect((yield* follow({ 'a.js': twice, 'b.js': required }))?.used).not.toContain('b.js:2:0');
  }),
);

it.effect('follows a function or a class that gets its name where the file exports it', () =>
  Effect.gen(function* () {
    const uses = "const run = require('./a');\nrun();\n";
    const possible = "const { total } = load('./a');\n";
    const expressions = ['function ‸total() {}', 'function* ‸total() {}', 'class ‸total {}'];

    for (const expression of expressions) {
      const files = { 'b.js': uses, 'c.js': possible };
      const found = yield* follow({ ...files, 'a.js': `module.exports = ${expression};\n` });

      expect(found).toMatchObject({
        defined: ['a.js:1:' + (17 + expression.indexOf('‸'))],
        used: ['b.js:1:6', 'b.js:2:0'],
        unsure: ['c.js:1:8'],
      });
    }

    // Other code can assign something else, so no use is certain.
    for (const code of [
      'module.exports = function ‸total() {};\nmodule.exports = other;\n',
      'exports = module.exports = function ‸total() {};\n',
      '(() => { module.exports = class ‸total {}; })();\n',
    ]) {
      const same = "const total = require('./a');\ntotal();\n";
      const found = yield* follow({ 'a.js': code, 'b.js': same });

      expect(found).toMatchObject({ used: [], unsure: ['b.js:1:6', 'b.js:2:0'] });
    }

    const drawn = { 'a.jsx': 'function ‸Icon() {}\nmodule.exports = <Icon />;\n' };
    const run = "const view = require('./a.jsx');\n";

    expect((yield* follow({ ...drawn, 'b.js': run }))?.used).toEqual(['a.jsx:2:18']);
  }),
);

it.effect('does not follow an import that the code replaces', () =>
  Effect.gen(function* () {
    const load = { 'a.js': 'function load() {}\nmodule.exports = load;\n' };

    for (const change of [
      'load = mock;',
      '[load] = mocks;',
      'for (load of mocks) {}',
      'load ||= mock;',
      '(load as any) = mock;',
    ]) {
      const code = `let load = require('./a');\n${change}\n‸load();\n`;

      expect(yield* definedAt({ ...load, 'b.js': code })).toEqual([]);
    }

    const member = "const load = require('./a');\nload.x = 1;\n‸load();\n";

    expect(yield* definedAt({ ...load, 'b.js': member })).toEqual(['a.js:1:9']);
  }),
);

it.effect('lists the places that can reach a name through an object that holds it', () =>
  Effect.gen(function* () {
    const use = 'All.Panel;\n';

    for (const code of [
      'function ‸Panel() {}\nexport function All() {}\nAll.Panel = Panel;\n',
      'const ‸Panel = 1;\nexport const All = { Panel: Panel };\n',
      "const ‸Panel = 1;\nexport const All = { 'Panel': Panel };\n",
      'const ‸Panel = 1;\nexport class All { static Panel = Panel; }\n',
      'export const make = () => {\n  const ‸Panel = 1;\n  return { Panel };\n};\n',
    ]) {
      expect((yield* follow({ 'a.ts': code, 'b.ts': use }))?.unsure).toContain('b.ts:1:4');
    }
  }),
);

it.effect('lists only properties for a local name that an object holds', () =>
  Effect.gen(function* () {
    const make = 'export const make = () => {\n  const ‸total = 1;\n  return { total };\n};\n';
    const other = "import { total } from 'pkg';\nshow(total, item.total);\n";

    expect((yield* follow({ 'a.ts': make, 'b.ts': other }))?.unsure).toEqual(['b.ts:2:17']);
  }),
);

it.effect('does not look past a namespace that can have more parts', () =>
  Effect.gen(function* () {
    const dotted =
      'const x = 1;\nnamespace A { export const x = 2; }\nnamespace A.B { ‸x; }\nexport {};\n';

    const script = 'const x = 1;\nnamespace A { ‸x; }\n';
    const inner = 'const B = 1;\nnamespace A.B { }\nnamespace A { ‸B; }\nexport {};\n';
    const list = 'const A = 5;\nenum E { B = ‸A }\n';

    expect(yield* definedAt({ 'a.ts': dotted })).toEqual([]);
    expect(yield* definedAt({ 'a.ts': script })).toEqual([]);
    expect(yield* definedAt({ 'a.ts': inner })).toEqual([]);
    expect(yield* definedAt({ 'a.ts': list })).toEqual([]);
    expect(yield* definedAt({ 'a.ts': list + 'export {};\n' })).toEqual(['a.ts:1:6']);
  }),
);

/** Lets the first one wait until the second one is there too. */
const meeting = () => {
  const isComplete = Latch.makeUnsafe();
  let count = 0;

  return Effect.suspend(() => {
    count += 1;

    return count === 1 ? isComplete.await : isComplete.open;
  });
};

it.effect('finds the uses of two names in one file that are asked for at once', () =>
  Effect.gen(function* () {
    const files = new Map([
      ['a.ts', 'export const one = 1;\nexport const two = 2;\n'],
      ['b.ts', "import { one, two } from './a';\n"],
    ]);

    const beforeText = meeting();
    const beforeUses = meeting();

    const { find } = yield* codeLinks({
      has: (path) => files.has(path),
      read: (path) => {
        const met = path === 'a.ts' ? beforeText : Effect.void;

        return Effect.as(met, files.get(path) ?? '');
      },
      prepare: () => Effect.void,
      containing: () => Effect.as(beforeUses, ['b.ts']),
      countOthers: () => Effect.succeed(0),
    });

    const found = yield* Effect.all([find('a.ts', 1, 13), find('a.ts', 2, 13)], {
      concurrency: 'unbounded',
    });

    const uses = found.map((name) => name?.uses.map(({ path, start }) => [path, start]));

    expect(uses).toEqual([[['b.ts', 9]], [['b.ts', 14]]]);
  }),
);

it.effect('counts the files that are too long to read', () =>
  Effect.gen(function* () {
    const long = "import { total } from './a';\n" + '//'.repeat(600_000);
    const found = yield* follow({ 'a.ts': 'export const ‸total = 1;\n', 'b.ts': long });

    expect(found).toMatchObject({ used: [], unsure: [], tooLong: 1 });
  }),
);

it.effect('keeps an error to the statement that has it', () =>
  Effect.gen(function* () {
    const text = 'function f(a) {\n  return a = = 1;\n}\nfunction g(a) {\n  return ‸a;\n}\n';

    const lost = 'const visit = node, scope) => {\n  scope;\n};\nconst other = () => ‸scope;\n';

    expect(yield* definedAt({ 'a.ts': text })).toEqual(['a.ts:4:11']);
    expect(yield* definedAt({ 'a.ts': lost })).toEqual([]);
  }),
);

it.effect('does not follow a conditional assignment to module.exports', () =>
  Effect.gen(function* () {
    for (const code of [
      'function total() {}\nmodule.exports ||= total;',
      'module.exports ||= function total() {};',
      'module.exports ??= class total {};',
    ]) {
      const found = yield* follow({
        'a.js': code,
        'b.js': "const total = require('./a');\n‸total();",
      });

      expect(found).toMatchObject({ defined: ['b.js:1:6'], from: './a' });
    }
  }),
);

it.effect('lists a name in a broken export only as unknown', () =>
  Effect.gen(function* () {
    for (const expression of ['function total() { const x = ; }', 'class total { x = ; }']) {
      const found = yield* follow({
        'a.js': 'module.exports = ' + expression,
        'b.js': "const total = require('./a');\n‸total();",
      });

      expect(found).toMatchObject({
        defined: ['b.js:1:6'],
        unsure: ['a.js:1:' + (17 + expression.indexOf('total'))],
      });
    }
  }),
);

it.effect('does not retrace a chain of exports for each file it reads', () =>
  Effect.gen(function* () {
    const files = new Map([
      ['price.ts', 'export const total = 1;'],
      ['app.ts', "import { total } from './step12';\ntotal();"],
    ]);

    let previous = 'price';

    for (let step = 1; step <= 12; step++) {
      const name = 'step' + step;

      files.set(name + '.ts', `export * from './${previous}';`);
      previous = name;
    }

    let checks = 0;

    const { find } = yield* codeLinks({
      has: (path) => {
        if (path === 'step12.ts') {
          checks++;
        }

        return files.has(path);
      },
      read: (path) => Effect.succeed(files.get(path)),
      prepare: () => Effect.void,
      containing: () => Effect.succeed(['app.ts']),
      countOthers: () => Effect.succeed(0),
    });

    const found = yield* find('price.ts', 1, 13);

    expect(found?.uses).toHaveLength(2);
    // Each name can follow the import once to prepare files and once to resolve it.
    expect(checks).toBeLessThanOrEqual(4);
  }),
);

it.effect('follows the only non-test call through a spread and a returned object', () =>
  Effect.gen(function* () {
    const found = yield* follow({
      'send.ts': 'export const send = ({ deliver }) => ‸deliver();',
      'send.test.ts': "import { send } from './send'; send({ deliver: fake });",
      'main.ts':
        "import { send } from './send';\nfunction dispatch() {}\nconst make = () => ({ run: dispatch });\nconst parcel = make();\nconst options = { deliver: parcel.run };\nsend({ ...options });",
    });

    expect(found?.defined).toEqual(['main.ts:2:9']);
    expect(found?.passedIn).toMatchObject({ path: 'main.ts', line: 5, start: 18 });
  }),
);

it.effect('keeps the nearest passing line when the caller forwards a renamed parameter', () =>
  Effect.gen(function* () {
    const found = yield* follow({
      'a.js': [
        'const dispatch = () => true;',
        'function outer({ send: run }) {',
        '  inner(1, { run });',
        '}',
        'function inner(id, { run }) { ‸run(id); }',
        'outer({ send: dispatch });',
      ].join('\n'),
    });

    expect(found?.defined).toEqual(['a.js:1:6']);
    expect(found?.passedIn).toMatchObject({ path: 'a.js', line: 3, start: 13 });
    expect(found?.used).toEqual(['a.js:5:30']);
  }),
);

it.effect('reads a method from a returned object and lets later properties win', () =>
  Effect.gen(function* () {
    const found = yield* follow({
      'a.ts': [
        'function screen() { return { draw() {} }; }',
        'const { draw } = screen();',
        'const show = ({ draw }: Options) => ‸draw();',
        'show({ ...unknown, draw, ...{ other } });',
      ].join('\n'),
    });

    expect(found?.defined).toEqual(['a.ts:1:29']);
    expect(found?.passedIn).toMatchObject({ line: 4, start: 19 });
  }),
);

it.effect('keeps the parameter and says where an uncertain route ends', () =>
  Effect.gen(function* () {
    for (const [parameter, code, stopped] of [
      ['run', '', 0],
      ['run', 'show({run}); show({run});', 2],
      ['run', 'show({run}); register(show);', 'caller'],
      ['run', 'show({run(){}});', 'value'],
      ['run', 'show({run, ...other});', 'value'],
      ['run', 'const options = {run}; options.run = other; show(options);', 'value'],
      ['run', 'const options = {...options}; show(options);', 'value'],
      ['run', 'function make(){if(x)return {run};return {run:other}} show(make());', 'value'],
      ['run = other', 'show({run});', 'parameter'],
    ] as const) {
      const found = yield* follow({
        'a.ts': `const run = () => 1;\nfunction show({ ${parameter} }) { ‸run(); }\n${code}`,
      });

      expect(found, code).toMatchObject({ defined: ['a.ts:2:16'], stopped, passedIn: undefined });
    }
  }),
);

it.effect('skips the TypeScript this parameter when counting arguments', () =>
  Effect.gen(function* () {
    const found = yield* follow({
      'a.ts':
        'const one = 1, two = 2;\nfunction show(this:void, {run}, other){ ‸run(); }\nshow({run:one},{run:two});',
    });

    expect(found?.defined).toEqual(['a.ts:1:6']);
  }),
);

it.effect('stops at nested parameters and writes through aliases or nested properties', () =>
  Effect.gen(function* () {
    for (const [pattern, code] of [
      ['nested:{run}', 'show({nested:a});'],
      ['run', 'const alias = a; alias.run = two; show(a);'],
      ['run', 'function change(item){item.run=two;} change(a); show(a);'],
      [
        'run',
        'const box={cfg:a}; function change(item){item.run=two;} change(box.cfg); show(box.cfg);',
      ],
      ['run', 'let b=a; b.run=two; show(a);'],
      ['run', 'let b; b=a; b.run=two; show(a);'],
      ['run', 'const b={...{nested:a}}; b.nested.run=two; show(a);'],
      ['run', '(a as any).run=two; show(a);'],
      ['run', 'a!.run=two; show(a);'],
      ['run', '(a).run=two; show(a);'],
      ['run', 'const b={nested:a}; b.nested.run=two; show(a);'],
      ['run', 'for(a.run of [two]){} show(a);'],
      ['run', 'Object.assign(a,{run:two}); show(a);'],
      ['run', 'const b = {nested:{run:one}}; b.nested.run=two; show(b.nested);'],
      ['run', "delete a['run']; show(a);"],
    ] as const) {
      const found = yield* follow({
        'a.ts': `const one=1,two=2,a={run:one};\nfunction show({${pattern}}) { ‸run(); }\n${code}`,
      });

      const reason = pattern === 'run' ? 'value' : 'parameter';

      expect(found?.stopped, code).toBe(reason);
      expect(found?.passedIn).toBeUndefined();
    }
  }),
);

it.effect('stops at a named recursive expression or a tagged template call', () =>
  Effect.gen(function* () {
    const recursive = 'const show = function again({run}) { ‸run(); again({run:two}); };';
    const tagged = 'function show({run}) { ‸run(); } show`text`;';

    for (const text of [recursive, tagged]) {
      const found = yield* follow({ 'a.ts': `const one=1,two=2; ${text} show({run:one});` });

      expect(found?.stopped).toBeDefined();
    }
  }),
);

it.effect('can look up a name beside a deeply nested object', () =>
  Effect.gen(function* () {
    const text = 'const ‸start = ' + '{a:'.repeat(1700) + 'true' + '}'.repeat(1700);

    expect(yield* definedAt({ 'a.ts': text })).toEqual(['a.ts:1:6']);
  }),
);

it.effect('stops when another call can change the supplied object', () =>
  Effect.gen(function* () {
    for (const code of [
      "import { change } from './change'; change(config);",
      "import * as other from './change'; other.change(config);",
      'register(config);',
      'const change = function named(item){item.run=two;}; change(config);',
      'const box={cfg:config}; function change({cfg}){cfg.run=two;} change(box);',
      'const box={cfg:config}; function change(item){item.run=two;} change(box.cfg);',
      'const alias = config; register(alias);',
      'let alias = config; register(alias);',
      'registry.register(config);',
      'function change({cfg}) { cfg.run = two; } change({cfg:config});',
      'function change(item = {}) { item.run = two; } change(config);',
      'function change(...items) { items[1].run = two; } change(null,config);',
    ]) {
      const found = yield* follow({
        'app.js': `const one=1,two=2,config={run:one};\nfunction show({run}) { return ‸run; }\n${code}\nshow(config);`,
        'change.js': 'export function change(item) { item.run = 2; }',
      });

      expect(found, code).toMatchObject({
        defined: ['app.js:2:15'],
        stopped: 'value',
        passedIn: undefined,
      });
    }
  }),
);

it.effect('keeps the incoming value through a read-only helper and the imported call itself', () =>
  Effect.gen(function* () {
    const found = yield* follow({
      'show.js': 'export function show({run}) { return ‸run; }',
      'app.js':
        "import { show } from './show';\nconst one=1, config={run:one}; register(config.run); function read({run}) {return run;} read(config); show(config);",
    });

    expect(found?.defined).toEqual(['app.js:2:6']);
  }),
);

it.effect('stops at JavaScript rest and array patterns', () =>
  Effect.gen(function* () {
    for (const pattern of ['...{run}', '[{run}]']) {
      const found = yield* follow({
        'a.js': `const one=1; function show(${pattern}){return ‸run;} show({run:one});`,
      });

      expect(found?.stopped, pattern).toBe('parameter');
    }
  }),
);

it.effect('marks the supplied key inside a nested object', () =>
  Effect.gen(function* () {
    for (const call of [
      'show(bag.nested);',
      'function outer({nested}) { show(nested); } outer(bag);',
    ]) {
      const found = yield* follow({
        'a.js': `const one=1; function show({run}){return ‸run;}\nconst bag={nested:{\nrun:one}}; ${call}`,
      });

      expect(found?.passedIn).toMatchObject({ line: 3, start: 0 });
    }
  }),
);

it.effect('distinguishes an earlier caller from a reassigned parameter', () =>
  Effect.gen(function* () {
    for (const calls of ['', 'outer({});outer({});']) {
      const found = yield* follow({
        'a.js': `function show({run}){return ‸run;} function outer({run}){show({run})} ${calls}`,
      });

      expect(found?.stopped).toBe('forwarded');
    }

    const changed = yield* follow({
      'a.js': 'function show({run}){run=two; return ‸run;} show({run:one});',
    });

    expect(changed?.stopped).toBe('parameter');
  }),
);

it.effect('changing another object does not reassign the function it held', () =>
  Effect.gen(function* () {
    const found = yield* follow({
      'a.js':
        'const dispatch=()=>1; const bag={nested:{run:dispatch}}; function show({run}) {return ‸run()} show(bag.nested); const options={verify:dispatch}; let alias=options; alias.verify=retry;',
    });

    expect(found?.defined).toEqual(['a.js:1:6']);
  }),
);
