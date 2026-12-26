const emptyFile = /^index (?:0+\.\.e69de29|e69de29[\da-f]*\.\.0+)/mu;
const pureRename = /^similarity index 100%$/mu;
const said = /^This file (?:cannot be read|did not change|is empty)\.$/mu;
const modeChange = /^old mode /mu;

/** Says in words what is known about a change without any lines to show. */
export const summarize = (text: string): string => {
  if (emptyFile.test(text)) {
    return 'Empty file';
  }

  if (pureRename.test(text) && !modeChange.test(text)) {
    return 'Renamed without changes';
  }

  const [notice] = said.exec(text) ?? [];

  return notice ?? text.trim().replaceAll('\n', '  ·  ');
};
