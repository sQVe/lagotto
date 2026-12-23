const special = /[\\^$.*+?()[\]{}|]/gu;

/** Whether there is enough text to search for. One letter would match nearly every line. */
export const isSearchable = (query: string): boolean =>
  Array.from(query).length > 1 && query.trim() !== '';

/** Matches the text as written. Ignores case, unless the query has a capital letter. */
export const textPattern = (query: string): RegExp => {
  const written = query.replace(special, String.raw`\$&`);
  const flags = /\p{Lu}/u.test(query) ? 'gu' : 'giu';

  return new RegExp(written, flags);
};
