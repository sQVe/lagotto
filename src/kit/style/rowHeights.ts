export const rowHeights = {
  windowHeader: 40,
  line: 20,
  fileHeader: 32,
  fileGap: 12,
  fileRow: 24,
  gap: 28,
  image: 240,
  picture: 200,
} as const;

export const pixels = (height: number): string => height + 'px';

export const lineHeightOf = (element: Element): number =>
  Number.parseFloat(getComputedStyle(element).lineHeight);
