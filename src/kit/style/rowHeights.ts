export const rowHeights = {
  windowHeader: 32,
  line: 19,
  fileHeader: 26,
  fileGap: 12,
  fileRow: 23,
  gap: 28,
  image: 400,
  picture: 360,
} as const;

export const pixels = (height: number): string => height + 'px';

export const lineHeightOf = (element: Element): number =>
  Number.parseFloat(getComputedStyle(element).lineHeight);
