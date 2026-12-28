import type { LineRange } from '../../core/lineRanges.ts';
import type { Code, Covered, ShownComment, ShownLinesComment } from '../../core/review.ts';
import { codeSpan, fence, languageOf, longestLine } from './fences.ts';

type Comment = typeof ShownComment.Type;

type LinesComment = typeof ShownLinesComment.Type;

interface File {
  readonly path: string;
  readonly status: string;
  /** The name before a rename. */
  readonly from?: string;
}

interface Review {
  readonly files: readonly File[];
  readonly branch: string;
  readonly base: string;
  readonly defaultBase?: string;
  /** The code that each comment is about, by its id. */
  readonly code: ReadonlyMap<string, Code>;
}

const nameRange = ([from, to]: LineRange) => (from === to ? String(from) : from + '-' + to);

const nameRanges = (ranges: readonly LineRange[]) => ranges.map(nameRange).join(', ');

/**
 * Lines and characters the way that editors write them: “10:3-6”, or “10:3-12.6” from one line to
 * another. The first character is 1, and the last one is included.
 */
const nameCharacters = (ranges: readonly LineRange[], [from, to]: readonly [number, number]) => {
  const first = ranges[0]?.[0] ?? 0;
  const last = ranges.at(-1)?.[1] ?? 0;
  const start = first + ':' + (from + 1);

  if (first !== last) {
    return start + '-' + last + '.' + to;
  }

  return to === from + 1 ? start : start + '-' + to;
};

/** A line that an editor can open after the name of the file, or else a note about the lines. */
const placeOf = (
  comment: { readonly kind: 'file' } | ({ readonly kind: 'lines' } & typeof Covered.Type),
): { line?: string; note?: string } => {
  if (comment.kind === 'file') {
    return { note: 'whole file' };
  }

  const { lines, under, characters } = comment;
  const own = lines[under];

  if (lines.old.length > 0 && lines.new.length > 0) {
    return { note: 'old ' + nameRanges(lines.old) + ', new ' + nameRanges(lines.new) };
  }

  const cut = characters && nameCharacters(own, characters);
  const version = under === 'old' ? 'old ' : 'lines ';

  if (own.length > 1) {
    const part = cut === undefined ? '' : ', characters ' + cut;

    return { note: version + nameRanges(own) + part };
  }

  const line = cut ?? nameRanges(own);

  // An editor would open an old line in the new version.
  return under === 'old' ? { note: version + line } : { line };
};

/** Why a comment has no file in the diff. Against another branch, that need not mean an edit. */
export const describeAbsence = ({
  base,
  defaultBase,
}: Pick<Review, 'base' | 'defaultBase'>): string =>
  defaultBase === undefined ? 'no longer in the review' : 'not changed since ' + base;

/** What happened to the file and the code since. */
const describeChange = (file: File | undefined, isChanged: boolean, gone: string) =>
  file
    ? [
        file.from === undefined ? undefined : 'renamed from ' + codeSpan(file.from),
        file.status === 'D' ? 'deleted' : undefined,
        isChanged ? 'code changed since' : undefined,
      ]
    : [gone];

/** The part of a heading after the number, such as “`src/a.ts:10:3-6`” or “`src/a.ts` (old 12)”. */
const describePlace = (
  comment:
    | Pick<Extract<Comment, { kind: 'review' }>, 'kind'>
    | Pick<Extract<Comment, { kind: 'file' }>, 'kind' | 'path'>
    | Omit<LinesComment, 'id' | 'text' | 'index'>,
  file: File | undefined,
  gone: string,
) => {
  if (comment.kind === 'review') {
    return 'The whole review';
  }

  const path = file?.path ?? comment.path;

  if (path === undefined) {
    return 'A file that is no longer in the review';
  }

  const { line, note } = placeOf(comment);
  const isChanged = comment.kind === 'lines' && comment.was !== undefined;
  const changes = describeChange(file, isChanged, gone);
  const notes = [note, ...changes].filter((one) => one !== undefined);
  const target = line === undefined ? path : path + ':' + line;
  const name = codeSpan(target);

  return notes.length > 0 ? name + ' (' + notes.join(', ') + ')' : name;
};

const labelOf = (side: 'Old' | 'New', range: LineRange) => {
  const word = range[0] === range[1] ? ' line ' : ' lines ';

  return side + word + nameRange(range) + ':';
};

/** The characters of the lines, for each range. */
const selectedIn = (code: Code['new'], [from, to]: readonly [number, number]) =>
  code.map((lines, place) =>
    lines.map((line, row) => {
      const isFirst = place === 0 && row === 0;
      const isLast = place === code.length - 1 && row === lines.length - 1;

      const start = isFirst ? from : 0;
      const end = isLast ? to : undefined;

      return line.slice(start, end);
    }),
  );

const quoteSelected = (selected: Code['new'], language: string) => {
  const [lines = [], ...others] = selected;
  const [line = '', ...below] = lines;
  const isOneLine = others.length + below.length === 0 && !line.includes('\r');

  return isOneLine && line.length <= longestLine
    ? ['Selected: ' + codeSpan(line)]
    : ['Selected:', ...selected.map((some) => fence(some, language))];
};

const quoteCode = (
  { lines, under, characters }: typeof Covered.Type,
  code: Code,
  language: string,
): readonly string[] => {
  const label = lines.old.length + lines.new.length > 1;

  const quoteSide = (side: 'Old' | 'New', ranges: readonly LineRange[], read: Code['new']) =>
    ranges.flatMap((range, place) => {
      const from = place === 0 ? characters?.[0] : undefined;
      const block = fence(read[place] ?? [], language, from);

      return label ? [labelOf(side, range), block] : [block];
    });

  return [
    ...quoteSide('Old', lines.old, code.old),
    ...quoteSide('New', lines.new, code.new),
    ...(characters ? quoteSelected(selectedIn(code[under], characters), language) : []),
  ];
};

/** The code that a comment is about, or what it was when it changed since. */
const quoteSubject = (
  comment: LinesComment,
  file: File | undefined,
  read: Code | undefined,
): readonly string[] => {
  const language = languageOf(file?.path ?? comment.path ?? '');

  // The place of code that changed is a guess, so what is there now can be about something else.
  if (comment.was) {
    return ['It was:', ...comment.was.map((text) => fence(text.split('\n'), language))];
  }

  if (read) {
    return quoteCode(comment, read, language);
  }

  return file ? ['Lagotto could not read this code.'] : [];
};

/** What the reader wrote, marked so that Markdown in it cannot change what comes after. */
const quoteText = (text: string) =>
  text
    // Space before the first words can mean code.
    .replace(/^(?:[^\S\n]*\n)+/u, '')
    .trimEnd()
    .split('\n')
    .map((line) => (line === '' ? '>' : '> ' + line))
    .join('\n');

/** A part of a file with its code, to paste into a question. The question goes below it. */
export const placeText = (
  covered: typeof Covered.Type,
  file: File,
  code: Code,
): { readonly name: string; readonly text: string } => {
  const { line, note } = placeOf({ kind: 'lines', ...covered });
  const name = line === undefined ? file.path + ' (' + note + ')' : file.path + ':' + line;
  const described = describePlace({ kind: 'lines', ...covered }, file, '');
  const quoted = quoteCode(covered, code, languageOf(file.path));

  return { name, text: [described, ...quoted].join('\n\n') + '\n\n' };
};

/** One comment as it is among the others, without a number. */
export const oneCommentText = (
  comment: Comment,
  { files, code, ...review }: Review,
): { readonly name: string; readonly text: string } => {
  const file = comment.kind === 'review' ? undefined : files[comment.index];
  const quoted = comment.kind === 'lines' ? quoteSubject(comment, file, code.get(comment.id)) : [];
  const place = describePlace(comment, file, describeAbsence(review));

  return {
    name: 'the comment',
    text: [place, ...quoted, quoteText(comment.text)].join('\n\n') + '\n',
  };
};

/** The comments as Markdown, to hand to whoever makes the changes. */
export const commentText = (
  comments: readonly Comment[],
  { files, code, ...review }: Review,
): string => {
  const { branch, base } = review;
  const gone = describeAbsence(review);

  const written = comments.map((comment, place) => {
    const file = comment.kind === 'review' ? undefined : files[comment.index];

    const quoted =
      comment.kind === 'lines' ? quoteSubject(comment, file, code.get(comment.id)) : [];

    return [
      '## ' + (place + 1) + '. ' + describePlace(comment, file, gone),
      ...quoted,
      quoteText(comment.text),
    ];
  });

  const title = '# Review comments on ' + codeSpan(branch) + ' (against ' + codeSpan(base) + ')';

  return [title, ...written.flat()].join('\n\n') + '\n';
};
