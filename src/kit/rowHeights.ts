export const rowHeights = {
  windowHeader: 40,
  line: 20,
  fileHeader: 32,
  fileGap: 12,
  cardEdge: 1,
  fileRow: 24,
  image: 241,
  picture: 200,
} as const;

export const pixels = (height: number): string => height + 'px';
