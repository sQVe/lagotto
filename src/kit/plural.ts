export const plural = (count: number, noun: string, several: string = noun + 's'): string =>
  count + ' ' + (count === 1 ? noun : several);
