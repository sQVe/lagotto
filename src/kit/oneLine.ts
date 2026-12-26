/** Turns line breaks into spaces, for a row that shows spaces as written but has room for one line. */
export const oneLine = (text: string): string => text.replaceAll(/\r\n?|\n/gu, ' ');
