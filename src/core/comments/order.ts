/**
 * Adds a comment before those that were written after it, so that one that was deleted comes back in
 * its place.
 */
export const addInOrder = <C extends { readonly id: string }>(
  comments: readonly C[],
  comment: C,
  /** The ids of all comments, also deleted ones, in the order they were written. */
  order: readonly string[],
): readonly C[] => {
  const later = new Set(order.slice(order.indexOf(comment.id) + 1));
  const place = comments.findIndex(({ id }) => later.has(id));

  return place === -1 ? [...comments, comment] : comments.toSpliced(place, 0, comment);
};
