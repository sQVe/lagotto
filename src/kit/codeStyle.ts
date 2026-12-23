import { rowHeights } from './rowHeights.ts';

/** How the reader wants to see code. The names are those of the saved choices. */
export interface CodeStyle {
  /** The name of a font on this computer, or nothing for the one that comes with Lagotto. */
  readonly font: string;
  /** In pixels. */
  readonly textSize: number;
  /** In characters. */
  readonly tabWidth: number;
}

type FontWindow = typeof globalThis & {
  readonly queryLocalFonts?: () => Promise<readonly { readonly family: string }[]>;
};

export const ownFont = 'IBM Plex Mono';

/** The text size that `rowHeights.line` is made for. */
const usualSize = 13;

/** How tall a line is, in whole pixels, because scrolling adds up very many of them. */
export const lineHeight = (textSize: number): number =>
  Math.round((textSize * rowHeights.line) / usualSize);

/** A name as a CSS string, so that nothing in it can end the string. */
const quoted = (name: string) => {
  const safe = name
    .replaceAll(/\p{Cc}/gu, ' ')
    .trim()
    .replaceAll(/["\\]/gu, String.raw`\$&`);

  return `"${safe}"`;
};

const fontFamily = (font: string) =>
  font.trim() === '' ? 'var(--font-mono)' : quoted(font) + ', var(--font-mono)';

/** The styles that code below an element takes on. */
export const codeStyle = ({ font, textSize, tabWidth }: CodeStyle): Record<string, string> => ({
  '--font-source': fontFamily(font),
  '--text-source': textSize + 'px',
  '--size-line': lineHeight(textSize) + 'px',
  '--size-tab': String(tabWidth),
});

export const isSameStyle = (a: CodeStyle, b: CodeStyle): boolean =>
  a.font === b.font && a.textSize === b.textSize && a.tabWidth === b.tabWidth;

/** Text whose width differs from font to font. */
const sample = 'mmmiiiWWW10';

/** Whether a font is on this computer. A missing one is drawn as wide as each font after it. */
export const isInstalled = (font: string): boolean => {
  const canvas = document.createElement('canvas').getContext('2d');

  if (!canvas || font.trim().toLowerCase() === ownFont.toLowerCase()) {
    return true;
  }

  const widthIn = (family: string) => {
    canvas.font = '40px ' + family;

    return canvas.measureText(sample).width;
  };

  return ['monospace', 'serif'].some(
    (other) => widthIn(quoted(font) + ', ' + other) !== widthIn(other),
  );
};

/** The names of the fonts on this computer, or none when the browser does not tell. */
export const readFonts = async (): Promise<readonly string[]> => {
  const page: FontWindow = globalThis;

  try {
    const fonts = (await page.queryLocalFonts?.()) ?? [];

    return Array.from(new Set(fonts.map(({ family }) => family)));
  } catch {
    return [];
  }
};
