export const themes = ['System', 'Light', 'Dark'] as const;

type Theme = (typeof themes)[number];

const key = 'theme';

export const pickedTheme = (): Theme =>
  themes.find((theme) => theme === sessionStorage.getItem(key)) ?? 'System';

/** What each rule asked about the system, before a theme replaced it. */
const asked = new Map<CSSMediaRule, string>();

const darkRules = (rules: CSSRuleList): readonly CSSMediaRule[] =>
  [...rules].flatMap((rule) => {
    if (rule instanceof CSSMediaRule && rule.conditionText.includes('prefers-color-scheme')) {
      return [rule];
    }

    return rule instanceof CSSGroupingRule ? darkRules(rule.cssRules) : [];
  });

/** The styles follow the system, so another theme changes what their question about it means. */
export const applyTheme = (): void => {
  const theme = pickedTheme();

  const answers = { System: undefined, Light: 'not all', Dark: 'all' };

  for (const rule of [...document.styleSheets].flatMap(({ cssRules }) => darkRules(cssRules))) {
    asked.set(rule, rule.media.mediaText);
  }

  for (const [rule, question] of asked) {
    rule.media.mediaText = answers[theme] ?? question;
  }

  document.documentElement.style.colorScheme = theme === 'System' ? '' : theme.toLowerCase();
};

export const pickTheme = (theme: Theme): void => {
  sessionStorage.setItem(key, theme);
  applyTheme();
};
