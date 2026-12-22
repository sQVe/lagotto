export const rowHeights = {
  windowHeader: 48,
  line: 20,
  scrollbar: 6,
  fileHeader: 32,
  fileRow: 28,
} as const;

export const pixels = (height: number): string => height + 'px';
