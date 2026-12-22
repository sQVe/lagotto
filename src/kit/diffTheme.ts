import { registerCustomCSSVariableTheme } from '@pierre/diffs';

import shadowStyles from './diffShadow.css?inline';

const name = 'lagotto';

registerCustomCSSVariableTheme(name, {});

export const diffTheme = { theme: name, unsafeCSS: shadowStyles };
