export const rowHeights = {
  windowHeader: 40,
  line: 20,
  fileHeader: 32,
  fileGap: 12,
  cardFoot: 6,
  fileRow: 24,
  image: 246,
  picture: 200,
} as const;

export const pixels = (height: number): string => height + 'px';
