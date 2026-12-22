const emptyFile = /^index (?:0+\.\.e69de29|e69de29[\da-f]*\.\.0+)/mu;
const pureRename = /^similarity index 100%$/mu;
const modeChange = /^old mode /mu;

/** Says in words what Git reports about a change without any lines to show. */
export const summarize = (text: string): string => {
  if (emptyFile.test(text)) {
    return 'Empty file';
  }

  if (pureRename.test(text) && !modeChange.test(text)) {
    return 'Renamed without changes';
  }

  return text.trim().replaceAll('\n', '  ·  ');
};
