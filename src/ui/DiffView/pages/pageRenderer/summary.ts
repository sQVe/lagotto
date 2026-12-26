const emptyFile = /^index (?:0+\.\.e69de29|e69de29[\da-f]*\.\.0+)/mu;
const pureRename = /^similarity index 100%$/mu;

const said =
  /^This (?:file (?:cannot be read|did not change|is empty)|folder is a separate Git checkout)\.$/mu;

const modeChange = /^old mode /mu;
const modes = /^(?:old|new) mode \d+$/gmu;
const binary = /^Binary files (.*) differ$/mu;

const summarizeBinary = (names: string) => {
  if (names.startsWith('/dev/null and ')) {
    return 'Binary file added';
  }

  return names.endsWith(' and /dev/null') ? 'Binary file deleted' : 'Binary file changed';
};

/** Says in words what is known about a change without any lines to show. */
export const summarize = (text: string): string => {
  if (emptyFile.test(text)) {
    return 'Empty file';
  }

  if (pureRename.test(text) && !modeChange.test(text)) {
    return 'Renamed without changes';
  }

  const [, names] = binary.exec(text) ?? [];

  if (names !== undefined) {
    return [summarizeBinary(names), ...(text.match(modes) ?? [])].join('  ·  ');
  }

  const [notice] = said.exec(text) ?? [];

  return notice ?? text.trim().replaceAll('\n', '  ·  ');
};
