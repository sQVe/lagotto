import { Predicate } from 'effect';

const styling =
  /tailwind|unocss|windicss|stylex|styled-components|emotion|vanilla-extract|linaria|panda|^sass$|^sass-embedded$|^less$|^stylus$|^bootstrap$|daisyui|shadcn|fibre-ui|foldworks|effect-ui-extra|^@weft\/|bulma|open-props|stitches|goober|^@mui\/|chakra|mantine|radix-ui|picocss|foundation-sites|styled-system|postcss-(?:nested|preset|mixins)/u;

const groups = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];

export const dependencyProblems = (text: string): string[] => {
  const manifest: unknown = JSON.parse(text);
  const problems: string[] = [];

  for (const group of groups) {
    const dependencies = Predicate.hasProperty(manifest, group) ? manifest[group] : undefined;

    if (!Predicate.isObject(dependencies)) {
      continue;
    }

    for (const name of Object.keys(dependencies)) {
      if (styling.test(name)) {
        problems.push(
          `package.json: Remove ${name}. Lagotto styles with plain CSS and design tokens.`,
        );
      }
    }
  }

  return problems;
};
