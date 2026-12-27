import type { ContextMenuParams } from 'electron';

type Field = Pick<ContextMenuParams, 'isEditable' | 'misspelledWord' | 'dictionarySuggestions'> & {
  readonly editFlags: Pick<ContextMenuParams['editFlags'], 'canCut' | 'canCopy' | 'canPaste'>;
};

interface Item {
  readonly label?: string;
  readonly role?: 'cut' | 'copy' | 'paste';
  readonly type?: 'separator';
  readonly enabled?: boolean;
  readonly click?: () => void;
}

const separator = { type: 'separator' } as const;

/** The system menu for a right-click in a text field. Electron shows none by itself. */
export const textFieldMenu = (
  { isEditable, misspelledWord, dictionarySuggestions, editFlags }: Field,
  replaceMisspelling: (word: string) => void,
): readonly Item[] => {
  if (!isEditable) {
    return [];
  }

  const corrections = dictionarySuggestions.map((word) => ({
    label: word,
    click: () => {
      replaceMisspelling(word);
    },
  }));

  const none = { label: 'No spelling suggestions', enabled: false };
  const spelling = corrections.length === 0 ? [none] : corrections;

  return [
    ...(misspelledWord === '' ? [] : [...spelling, separator]),
    { role: 'cut', enabled: editFlags.canCut },
    { role: 'copy', enabled: editFlags.canCopy },
    { role: 'paste', enabled: editFlags.canPaste },
  ];
};
