/** Reads what the window shows before the page loads, so that the theme stays the only list. */
export const windowColorsIn = (
  theme: string,
  dark: boolean,
): { surface: string; header: string; text: string } => {
  const [light = '', ...rest] = theme.split('@media (prefers-color-scheme: dark)');
  const scheme = dark ? rest.join('') : light;

  const color = (name: string) => {
    const value = new RegExp('--color-' + name + ':\\s*(#[0-9a-f]{6});').exec(scheme)?.[1];

    if (value === undefined) {
      const kind = dark ? 'dark' : 'light';

      throw new Error('The theme has no --color-' + name + ' for ' + kind);
    }

    return value;
  };

  return { surface: color('surface'), header: color('surface-sidebar'), text: color('text') };
};
