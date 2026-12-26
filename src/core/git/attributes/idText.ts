/** Text that Git leaves out, unless it is an id that Git wrote there itself. */
const textInId = /\$Id:(?! [\da-f]{40,64} \$)[^\n$]+\$/u;

const writtenId = /\$Id: [\da-f]{40,64} \$/gu;

/** What Git replaces with an id of its own when it writes a file. It leaves text with a space alone. */
const replacedId = /\$Id:[^\n$]?[^\n $]* ?\$/gu;

export const holdsText = (text: string): boolean => textInId.test(text);

const withoutIds = (text: string, id: RegExp) =>
  text.replaceAll('\r\n', '\n').replaceAll(id, () => '$Id$');

/** Whether a file on the disk is what Git wrote for this content, with ids in place of text. */
export const lostText = (content: string, onDisk: string): boolean =>
  holdsText(content) &&
  content !== onDisk &&
  withoutIds(content, replacedId) === withoutIds(onDisk, writtenId);
