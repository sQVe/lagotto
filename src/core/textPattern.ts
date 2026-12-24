const special = /[\\^$.*+?()[\]{}|]/gu;

/** A single letter would match nearly every line. */
export const isSearchable = (query: string): boolean =>
  Array.from(query).length > 1 && query.trim() !== '';

export const textPattern = (query: string): RegExp => {
  const written = query.replace(special, String.raw`\$&`);
  const flags = /\p{Lu}/u.test(query) ? 'gu' : 'giu';

  return new RegExp(written, flags);
};
