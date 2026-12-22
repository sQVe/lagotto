import { Predicate } from 'effect';
import { parseSync } from 'vite-plus';

import { literalColor, valueColor } from './colors.ts';
import { buttonPath, unknownNames } from './names.ts';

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

const calculated = new Set([
  'height',
  'width',
  'top',
  'left',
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
  const fixed = Array.isArray(expressions) && expressions.length === 0 && Array.isArray(quasis);

  return node.type === 'TemplateLiteral' && fixed ? literalText(quasis[0]) : undefined;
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

const styleValue = (name: string, value: unknown): boolean => {
  const text = literalText(value);
  const fixed = text !== undefined && text !== 'auto' && text !== '';

  const permitted = calculated.has(name) || name.startsWith('--size-');

  return permitted && !fixed;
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

  return callRules
    .filter(({ methods, breaks }) => methods.includes(method) && breaks(call))
    .map(({ message }) => message);
};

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

  return builder && name === 'button' ? [button] : [];
};

const valueProblems = (name: string, value: unknown): string[] => {
  const text = literalText(value);

  if (name === 'unsafeCSS' && isSyntax(value) && value.type !== 'Identifier') {
    return ['Put the library styles in a .css file and import it with ?inline.'];
  }

  if (name === 'theme' && text !== undefined) {
    return ['Use diffTheme from src/kit/diffTheme.ts, so the diff follows the theme file.'];
  }

  const painted = /color|^fillStyle$|^strokeStyle$/iu.test(name);
  const color = painted ? valueColor(text ?? '') : undefined;
  const reported = color === undefined || literalColor(color) !== undefined;

  return reported ? [] : [`Replace ${color} with a --color-* token from src/kit/style/theme.css.`];
};

const importProblems = (node: Syntax): string[] => {
  const source = literalText(node['source']) ?? '';
  const list: unknown[] = Array.isArray(node['specifiers']) ? node['specifiers'] : [];
  const imported = list.map((item) => (isSyntax(item) ? keyName(item['imported']) : ''));
  const kit = source === 'effect/ui/kit' && imported.includes('Button');

  return kit ? [button] : [];
};

const assignmentProblems = (node: Syntax): string[] => {
  const left = node['left'];
  const target = isSyntax(left) ? member(left['object']) : '';
  const misplaced = target === 'style' && !styleValue(member(left), node['right']);

  return misplaced ? [inline] : valueProblems(member(left), node['right']);
};

const textProblems = (node: Syntax, names: ReadonlySet<string>): string[] => {
  const text = literalText(node) ?? '';
  const color = literalColor(text);
  const problems = unknownNames(text, names);

  if (color !== undefined) {
    problems.push(`Replace ${color} with a --color-* token from src/kit/style/theme.css.`);
  }

  return problems;
};

const nodeProblems = (node: Syntax, names: ReadonlySet<string>): string[] => {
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
      return assignmentProblems(node);
    case 'Literal':
      return textProblems(node, names);
    case 'TemplateElement':
      return textProblems(node, names);
    default:
      return [];
  }
};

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

export const codeProblems = (path: string, text: string, names: ReadonlySet<string>): string[] => {
  const problems: string[] = [];
  const { program, errors } = parseSync(path, text);

  if (errors.length > 0) {
    throw new Error('Cannot parse ' + path);
  }

  visit(program, (node) => {
    const start = Predicate.isNumber(node['start']) ? node['start'] : 0;
    const before = text.slice(0, start).split('\n');
    const line = String(before.length);

    for (const problem of nodeProblems(node, names)) {
      if (path !== buttonPath || problem !== button) {
        problems.push(`${path}:${line}: ${problem}`);
      }
    }
  });

  return problems;
};
