interface Part {
  readonly start: number;
  /** The place of the first part after this one and all inside it. */
  end: number;
  readonly target: string | undefined;
}

/** The browser copies all that a `use` repeats, and the window stands still while it does. */
const partLimit = 30_000;

const ignored = [
  '!--[^]*?--',
  String.raw`!\[CDATA\[[^]*?\]\]`,
  String.raw`!DOCTYPE[^[>]*(?:\[[^]*?\]\s*)?`,
  String.raw`\?[^]*?\?`,
];

const tag = String.raw`(?<tag>[^\s/>!?]+(?:[\s/](?:[^"'>]|"[^"]*"|'[^']*')*)?)`;
const endTag = String.raw`(?<endTag>/)[^>]*`;

/** Each match starts where the last one ended, so reading stops at what is not an SVG. */
const markup = new RegExp('[^<]*<(?:' + [...ignored, endTag, tag].join('|') + ')>', 'guy');

const id = /\sid\s*=\s*["'](?<value>[^"']+)/u;

const repeated = /^(?:[\w-]+:)?use\s(?:[^]*?\s)?(?:[\w-]+:)?href\s*=\s*["']#(?<value>[^"']+)/u;

const valueOf = (pattern: RegExp, text: string) => pattern.exec(text)?.groups?.['value'];

const read = (source: string) => {
  const parts: Part[] = [];
  const named = new Map<string, Part>();
  const open: Part[] = [];

  const close = () => {
    const part = open.pop();

    if (part) {
      part.end = parts.length;
    }
  };

  for (const { groups } of source.matchAll(markup)) {
    const text = groups?.['tag'];

    if (groups?.['endTag'] !== undefined) {
      close();
    }

    if (text === undefined) {
      continue;
    }

    const part = { start: parts.length, end: Infinity, target: valueOf(repeated, text) };
    const name = valueOf(id, text);

    parts.push(part);
    open.push(part);

    if (name !== undefined && !named.has(name)) {
      named.set(name, part);
    }

    if (text.endsWith('/')) {
      close();
    }
  }

  return { parts, named };
};

/** Whether an SVG has more parts than the window can draw at once, with every repeat counted. */
export const hasTooManyParts = (source: string): boolean => {
  const { parts, named } = read(source);
  const whole = { start: 0, end: parts.length };

  const inside: { readonly part: Omit<Part, 'target'>; next: number }[] = [
    { part: whole, next: 0 },
  ];

  let count = 0;

  while (count <= partLimit) {
    const current = inside.at(-1);

    if (!current) {
      return false;
    }

    const part = parts[current.next++];

    if (!part || current.next > current.part.end) {
      inside.pop();

      continue;
    }

    count++;

    const target = named.get(part.target ?? '');

    // The browser leaves out a part that repeats itself.
    if (target && !inside.some((outer) => outer.part === target)) {
      inside.push({ part: target, next: target.start });
    }
  }

  return true;
};
