import { Predicate } from 'effect';
import { parseSync } from 'vite-plus';

import { textColor, valueColor } from './colors.ts';
import { buttonPath, diffThemePath, unknownNames } from './names.ts';

type Syntax = Readonly<Record<string, unknown>> & { readonly type: string };

interface Call {
  readonly method: string;
  readonly values: readonly unknown[];
  readonly text: string | undefined;
}

interface CallRule {
  readonly methods: readonly string[];
  readonly breaks: (call: Call) => boolean;
  readonly message: string;
}

const isSyntax = (value: unknown): value is Syntax =>
  Predicate.hasProperty(value, 'type') && Predicate.isString(value.type);

const visit = (value: unknown, enter: (node: Syntax) => void) => {
  if (Array.isArray(value)) {
    for (const item of value) {
      visit(item, enter);
    }
  } else if (isSyntax(value)) {
    enter(value);

    for (const child of Object.values(value)) {
      visit(child, enter);
    }
  }
};

const calculated = new Set([
  'height',
  'width',
  'top',
  'left',
  'bottom',
  'right',
  'maxHeight',
  'minHeight',
  'maxWidth',
  'minWidth',
  'transform',
  'translate',
  'paddingTop',
  'paddingInlineStart',
]);

const inline = 'Style a class instead. Inline styles are only for calculated sizes and positions.';

const literalText = (node: unknown): string | undefined => {
  if (!isSyntax(node)) {
    return undefined;
  }

  if (node.type === 'Literal') {
    return String(node['value']);
  }

  if (node.type === 'TemplateElement' && Predicate.hasProperty(node['value'], 'raw')) {
    return String(node['value'].raw);
  }

  const { expressions, quasis } = node;
  const whole = Array.isArray(expressions) && expressions.length === 0 && Array.isArray(quasis);

  return node.type === 'TemplateLiteral' && whole ? literalText(quasis[0]) : undefined;
};

const keyName = (key: unknown): string => {
  if (isSyntax(key) && Predicate.isString(key['name'])) {
    return key['name'];
  }

  return literalText(key) ?? '';
};

/** The property a member expression reads, such as `style` in `element.style`. */
const member = (node: unknown): string =>
  isSyntax(node) && node.type === 'MemberExpression' ? keyName(node['property']) : '';

/** Whether a value is written out, such as `30 + 'px'` or `pixels(30)`. */
const fixed = (node: unknown): boolean => {
  if (literalText(node) !== undefined) {
    return true;
  }

  if (!isSyntax(node)) {
    return false;
  }

  const values: unknown = node['arguments'];

  if (node.type === 'UnaryExpression') {
    return fixed(node['argument']);
  }

  if (node.type === 'CallExpression' && Array.isArray(values)) {
    const receiver = isSyntax(node['callee']) ? node['callee']['object'] : undefined;
    const free = receiver !== undefined && !fixed(receiver);

    return !free && values.length > 0 && values.every(fixed);
  }

  return node.type === 'BinaryExpression' && fixed(node['left']) && fixed(node['right']);
};

const styleValue = (name: string, value: unknown): boolean => {
  const text = literalText(value);
  const reset = text === 'auto' || text === '';

  const permitted = calculated.has(name) || name.startsWith('--size-');

  const free = reset || !fixed(value);

  return permitted && free;
};

const styleObject = (value: unknown): boolean => {
  if (!isSyntax(value) || !Array.isArray(value['properties'])) {
    return false;
  }

  return value['properties'].every(
    (property) =>
      isSyntax(property) &&
      property.type === 'Property' &&
      styleValue(keyName(property['key']), property['value']),
  );
};

const valueProblems = (name: string, value: unknown): string[] => {
  const text = literalText(value);

  const painted = /color|^(?:fill|stroke)(?:Style)?$/iu.test(name);
  const color = painted ? valueColor(text ?? '') : undefined;
  const reported = color === undefined || textColor(color) !== undefined;

  return reported ? [] : [`Replace ${color} with a --color-* token from src/kit/style/theme.css.`];
};

const button =
  'Use button or buttonElement from src/kit/button.ts, so every button looks and behaves alike.';

const hidden = 'Put styles in a .css file, so the design system check can read them.';

const callRules: readonly CallRule[] = [
  { methods: ['style'], breaks: ({ values }) => !styleObject(values[0]), message: inline },
  {
    methods: ['setProperty'],
    breaks: ({ text = '', values }) => !styleValue(text, values[1]),
    message: inline,
  },
  { methods: ['attr', 'setAttribute'], breaks: ({ text }) => text === 'style', message: inline },
  {
    methods: ['assign'],
    breaks: ({ values }) => values.some((value) => member(value) === 'style'),
    message: inline,
  },
  { methods: ['insertRule', 'replaceSync', 'addRule'], breaks: () => true, message: hidden },
  { methods: ['createElement'], breaks: ({ text }) => text === 'style', message: hidden },
  { methods: ['createElement'], breaks: ({ text }) => text === 'button', message: button },
  {
    methods: ['attr', 'setAttribute'],
    breaks: ({ text, values }) => text === 'role' && literalText(values[1]) === 'button',
    message: button,
  },
];

const callProblems = (node: Syntax): string[] => {
  const method = member(node['callee']);
  const values: unknown[] = Array.isArray(node['arguments']) ? node['arguments'] : [];
  const call = { method, values, text: literalText(values[0]) };

  const problems = callRules
    .filter(({ methods, breaks }) => methods.includes(method) && breaks(call))
    .map(({ message }) => message);

  if (method === 'attr' || method === 'setAttribute') {
    problems.push(...valueProblems(call.text ?? '', values[1]));
  }

  // Calling `.button(...)` or chaining from `.button` builds one, whatever the builder is named.
  if (method === 'button') {
    problems.push(button);
  }

  return problems;
};

const builderMethods = new Set(['children', 'class', 'attr', 'on', 'onMount', 'disabled']);

const memberProblems = (node: Syntax): string[] => {
  const name = member(node);
  const object = node['object'];

  if (name === 'cssText') {
    return [inline];
  }

  const builder = isSyntax(object) && object['name'] === 'h';
  const element = builder && name === 'style';

  if (element || name === 'adoptedStyleSheets') {
    return [hidden];
  }

  const chained = member(object) === 'button' && builderMethods.has(name);
  const taken = builder && name === 'button';

  return chained || taken ? [button] : [];
};

const importProblems = (node: Syntax): string[] => {
  const source = literalText(node['source']) ?? '';
  const list: unknown[] = Array.isArray(node['specifiers']) ? node['specifiers'] : [];
  const imported = list.map((item) => (isSyntax(item) ? keyName(item['imported']) : ''));
  const problems: string[] = [];

  if (source === 'effect/ui/kit' && imported.includes('Button')) {
    problems.push(button);
  }

  if (!source.startsWith('.') && source.includes('.css')) {
    problems.push(`Remove ${source}. Lagotto styles with its own plain CSS.`);
  }

  return problems;
};

const assignmentProblems = (node: Syntax, aliases: ReadonlySet<string>): string[] => {
  const left = node['left'];
  const object = isSyntax(left) ? left['object'] : undefined;
  const styled = member(object) === 'style' || aliases.has(keyName(object));
  const misplaced = styled && !styleValue(member(left), node['right']);

  return misplaced ? [inline] : valueProblems(member(left), node['right']);
};

const textProblems = (node: Syntax, names: ReadonlySet<string>): string[] => {
  const text = literalText(node) ?? '';
  const color = Predicate.hasProperty(node, 'regex') ? undefined : textColor(text);
  const problems = unknownNames(text, names);

  if (color !== undefined) {
    problems.push(`Replace ${color} with a --color-* token from src/kit/style/theme.css.`);
  }

  return problems;
};

const properties = (node: unknown): Syntax[] => {
  const list: unknown = isSyntax(node) ? node['properties'] : undefined;

  return Array.isArray(list) ? list.filter(isSyntax) : [];
};

const declaratorProblems = (node: Syntax): string[] => {
  const source = node['init'];
  const builder = isSyntax(source) && source['name'] === 'h';
  const taken = properties(node['id']).some((property) => keyName(property['key']) === 'button');

  return builder && taken ? [button] : valueProblems(keyName(node['id']), source);
};

const diff = 'Use diffTheme from src/kit/diffTheme.ts, so the diff follows the theme file.';

/** Only one file may give Pierre a theme or styles, and its styles come from a checked file. */
const libraryProblems = (path: string, program: Syntax): string[] => {
  const styles = new Set<string>();
  const keys: Syntax[] = [];
  const assigned: string[] = [];
  const sources: string[] = [];

  visit(program, (node) => {
    if (node.type === 'Property') {
      keys.push(node);
    }

    if (node.type === 'AssignmentExpression') {
      assigned.push(member(node['left']));
    }

    if (node.type === 'ImportDeclaration') {
      const source = literalText(node['source']) ?? '';
      const list: unknown[] = Array.isArray(node['specifiers']) ? node['specifiers'] : [];

      sources.push(source);

      if (/^\.{1,2}\/.*\.css\?inline$/u.test(source)) {
        list.filter(isSyntax).forEach((item) => styles.add(keyName(item['local'])));
      }
    }
  });

  const unsafe = keys.filter((node) => keyName(node['key']) === 'unsafeCSS');

  const themes = keys.filter((node) => keyName(node['key']) === 'theme');

  if (path === diffThemePath) {
    const problems: string[] = [];

    if (!unsafe.every((node) => styles.has(keyName(node['value'])))) {
      problems.push(`${path}: Import the library styles from a .css file with ?inline.`);
    }

    if (themes.some((node) => fixed(node['value']))) {
      problems.push(`${path}: Use the theme this file registers, so the diff follows the tokens.`);
    }

    return problems;
  }

  const library = sources.some((source) => source.startsWith('@pierre/'));
  const chosen = themes.length > 0 || assigned.includes('theme');
  const themed = library && chosen;
  const injected = unsafe.length > 0 || assigned.includes('unsafeCSS');

  return themed || injected ? [`${path}: ${diff}`] : [];
};

/** Variables that hold an element's inline style. */
const styleAliases = (program: unknown): Set<string> => {
  const aliases = new Set<string>();

  visit(program, (node) => {
    if (node.type === 'VariableDeclarator' && member(node['init']) === 'style') {
      aliases.add(keyName(node['id']));
    }
  });

  return aliases;
};

const nodeProblems = (
  node: Syntax,
  names: ReadonlySet<string>,
  aliases: ReadonlySet<string>,
): string[] => {
  switch (node.type) {
    case 'CallExpression':
      return callProblems(node);
    case 'MemberExpression':
      return memberProblems(node);
    case 'ImportDeclaration':
      return importProblems(node);
    case 'Property':
      return valueProblems(keyName(node['key']), node['value']);
    case 'AssignmentExpression':
      return assignmentProblems(node, aliases);
    case 'VariableDeclarator':
      return declaratorProblems(node);
    case 'Literal':
      return textProblems(node, names);
    case 'TemplateElement':
      return textProblems(node, names);
    default:
      return [];
  }
};

export const codeProblems = (path: string, text: string, names: ReadonlySet<string>): string[] => {
  const problems: string[] = [];
  const { program, errors } = parseSync(path, text);

  if (errors.length > 0) {
    throw new Error('Cannot parse ' + path);
  }

  const aliases = styleAliases(program);

  if (isSyntax(program)) {
    problems.push(...libraryProblems(path, program));
  }

  visit(program, (node) => {
    const start = Predicate.isNumber(node['start']) ? node['start'] : 0;
    const before = text.slice(0, start).split('\n');
    const line = String(before.length);

    for (const problem of nodeProblems(node, names, aliases)) {
      if (path !== buttonPath || problem !== button) {
        problems.push(`${path}:${line}: ${problem}`);
      }
    }
  });

  return problems;
};
