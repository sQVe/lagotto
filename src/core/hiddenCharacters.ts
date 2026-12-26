/**
 * Characters that nobody can see, or that turn the direction of a line, so that text reads as
 * something else than it is. Emoji and some languages need the joiners U+200C and U+200D, and the
 * flags of England, Scotland and Wales are a black flag with a few tag characters after it. One
 * variation selector picks the look of an emoji or a Chinese character, but more in a row can
 * carry a text.
 */
const hidden =
  /[\u00AD\u061C\u115F\u1160\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\u3164\uFEFF\uFFA0]|(?<!\u{1F3F4}[\u{E0030}-\u{E0039}\u{E0061}-\u{E007A}]{0,6})[\u{E0000}-\u{E007F}]|(?<!\p{Ideographic})[\u{E0100}-\u{E01EF}]|(?<=[\uFE00-\uFE0F\u{E0100}-\u{E01EF}])[\uFE00-\uFE0F]/gu;

export const holdsHidden = (text: string): boolean => text.search(hidden) !== -1;

/** Shows a sign in place of each hidden character. The rest stays, and the signs count as many. */
export const showHidden = (text: string): string => text.replaceAll(hidden, '\uFFFD');
