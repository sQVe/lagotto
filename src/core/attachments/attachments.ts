interface Attached {
  readonly path: string;
  readonly isPicture: boolean;
}

/** The most bytes that a file can have to be attached. */
export const attachmentLimit = 52_428_800;

export const tooLarge = 'Files can be up to 50 MB.';

export const attachmentsFolder = 'attachments';

const longestStem = 80;
const longestExtension = 12;

/** Names that the host gives the folders of attached files, one for each content. */
const place = /^\/(?:.*\/)?attachments\/[0-9a-f]{32}\/(?<name>[^/]+)$/u;

/** A name that needs no quotes or escapes in Markdown, a shell or a file system. */
export const safeName = (name: string): string => {
  const clean = name
    .normalize('NFC')
    .replaceAll(/[^\p{L}\p{M}\p{N}._-]+/gu, '-')
    .replace(/^(?:-|\.+(?=[.-]|$))+/u, '');

  const dot = clean.lastIndexOf('.');
  const hasExtension = dot > 0 && clean.length - dot <= longestExtension;
  const stem = hasExtension ? clean.slice(0, dot) : clean;
  const extension = hasExtension ? clean.slice(dot) : '';

  return (Array.from(stem).slice(0, longestStem).join('') || 'file') + extension;
};

/** The name of an attached file, when the address in some Markdown is of one. */
export const attachmentName = (address: string): string | undefined => {
  const name = place.exec(address)?.groups?.name;

  return name === undefined || name === '..' ? undefined : name;
};

/** What stands in a comment for a file, so that whoever gets the comment can open it. */
export const attachmentMarkdown = ({ path, isPicture }: Attached): string => {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const address = /[\s()]/u.test(path) ? '<' + path + '>' : path;

  return (isPicture ? '![' : '[') + name + '](' + address + ')';
};

const link = /!?\[[^[\]\n]*\]\((?:<(?<wrapped>[^>\n]+)>|(?<bare>[^\s()]+))\)/gu;

/** The text of a comment with only the names of its files, for where there is no room for more. */
export const nameAttachments = (text: string): string =>
  text.replaceAll(
    link,
    (whole, wrapped: string | undefined, bare: string | undefined) =>
      attachmentName(wrapped ?? bare ?? '') ?? whole,
  );
