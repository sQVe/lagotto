/** What one file and line of the review stand for in an editor command. */
interface Place {
  /** The full path. */
  readonly file: string;
  readonly line: number;
}

const wholeCommand = /^(?:[^"']|"[^"]*"|'[^']*')*$/u;
const word = /(?:[^\s"']|"[^"]*"|'[^']*')+/gu;
const quoted = /"([^"]*)"|'([^']*)'/gu;
const placeholder = /\{(file|line)\}/gu;

const splitCommand = (command: string) =>
  Array.from(command.matchAll(word), ([written]) => written.replace(quoted, '$1$2'));

const holdsPlace = (part: string) => /\{(?:file|line)\}/u.test(part);

/** Says what is wrong with an editor command, for the reader who wrote it. */
export const editorFault = (command: string): string | undefined => {
  const [program = '', ...rest] = splitCommand(command);

  if (!wholeCommand.test(command)) {
    return 'A quote is not closed.';
  }

  if (program === '' || holdsPlace(program)) {
    return 'Start with the program to run.';
  }

  if (program.includes('/') && !program.startsWith('/')) {
    return 'Write the full path of the program, without ~.';
  }

  if (!rest.some((part) => part.includes('{file}'))) {
    return 'Add {file} where the file goes.';
  }

  // Such a word is often a script for a shell, where a file name could run as a command.
  if (rest.some((part) => /\s/u.test(part) && holdsPlace(part))) {
    return 'Put {file} and {line} outside quotes. For more than one step, run a script of your own.';
  }

  return undefined;
};

/** Splits the command first, so a file name stays in one argument whatever it holds. */
export const fillCommand = (
  command: string,
  { file, line }: Place,
): { readonly program: string; readonly args: readonly string[] } => {
  const [program = '', ...rest] = splitCommand(command);

  // In one pass, because a file name can hold a placeholder too.
  const args = rest.map((part) =>
    part.replace(placeholder, (_, name) => (name === 'file' ? file : String(line))),
  );

  return { program, args };
};
