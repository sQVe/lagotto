const preference = 'lagotto.markdown.v1';

export const preferred = (): boolean => {
  try {
    return localStorage.getItem(preference) !== 'source';
  } catch {
    return true;
  }
};

export const saveDefault = (rendered: boolean): boolean => {
  try {
    const mode = rendered ? 'rendered' : 'source';

    localStorage.setItem(preference, mode);

    return true;
  } catch {
    return false;
  }
};
