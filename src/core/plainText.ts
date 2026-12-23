/** Replace controls and separators so untrusted text can't reorder or split surrounding text. */
export const plainText = (text: string, limit: number): string => {
  const letters = Array.from(text.replaceAll(/[\p{C}\p{Zl}\p{Zp}]/gu, '\uFFFD'));

  return letters.length > limit ? letters.slice(0, limit).join('') + '…' : letters.join('');
};
