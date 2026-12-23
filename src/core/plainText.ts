/** Shortens text from a repository, and drops what could change how the text around it reads. */
export const plainText = (text: string, limit: number): string => {
  const letters = Array.from(text.replaceAll(/[\p{C}\p{Zl}\p{Zp}]/gu, '\uFFFD'));

  return letters.length > limit ? letters.slice(0, limit).join('') + '…' : letters.join('');
};
