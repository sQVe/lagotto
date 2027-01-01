import type { SavedComment } from '../../core/comments/comments.ts';
import type { Comment, LinesComment } from '../../core/review.ts';
import type { OpenReview } from '../loadedReviews.ts';

/** The file that a comment is in, also after a rename, or nothing when it has left the diff. */
export const fileOf = ({ about }: SavedComment, files: OpenReview['files']): number | undefined => {
  if (about.kind === 'review') {
    return undefined;
  }

  const { path, from: first } = about;
  const isOld = about.kind === 'lines' && about.quotes.at(-1)?.side === 'old';
  const named = files.flatMap((file, index) => (file.path === path ? { file, index } : []));
  // A file that Git stopped tracking is listed twice, as deleted and as new.
  const version = named.find(({ file }) => (file.status === 'D') === isOld);
  const found = (version ?? named[0])?.index;

  if (found !== undefined) {
    return found;
  }

  const names = new Set([path, first]);
  const renamed = files.findIndex(({ from }) => from !== undefined && names.has(from));
  const index = renamed === -1 ? files.findIndex((file) => file.path === first) : renamed;

  return index === -1 ? undefined : index;
};

export const namesOf = ({
  path,
  from,
}: OpenReview['files'][number]): { readonly path: string; readonly from?: string } => ({
  path,
  ...(from === undefined ? {} : { from }),
});

/** What a comment without lines is about, or nothing when its file is unknown. */
export const aboutWhole = (
  comment: Exclude<typeof Comment.Type, typeof LinesComment.Type>,
  files: OpenReview['files'],
): SavedComment['about'] | undefined => {
  if (comment.kind === 'review') {
    return { kind: 'review' };
  }

  const file = files[comment.index];

  return file && { kind: 'file', ...namesOf(file) };
};
