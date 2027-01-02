# Design system

Follow these rules when you change anything a user sees. `pnpm run check` covers the CSS files and
the themes. It does not look for motion, inline styles, unwrapped controls or styling libraries in
code, so check those yourself. When it fails, fix the style. Do not loosen the check to make a
change pass. [ADR 0018](./adr/0018-design-tokens.md) holds the reasons for the styles.

## Use what exists

- Take colors from [theme.css](../src/kit/style/theme.css). Take fonts, text sizes, spaces and
  corner radii from [tokens.css](../src/kit/style/tokens.css). Those files are the only list.
- Set parts apart with space or tone, not with lines. Use `--color-surface-raised` for what lies on
  top of the page, such as a menu or a comment. [ADR 0038](./adr/0038-paper-look.md) says why.
- Pick a token by its purpose, not its value. Use `--color-danger` for errors only, even when
  another label needs the same red.
- Use `button` in views and `buttonElement` in code that builds DOM nodes. Both are in
  [button.ts](../src/kit/controls/button.ts).
- Use an icon from [icons.ts](../src/kit/icons/icons.ts) for a control when one says enough, without
  its name beside it. They are from Lucide, so take a new one from there too.
  [ADR 0031](./adr/0031-lucide-icons.md) and [ADR 0032](./adr/0032-icon-controls.md) say why.
- Give a control a tooltip with `tip` in views and `setTip` in code that builds DOM nodes. Both are
  in [Tooltip.ts](../src/kit/overlays/Tooltip.ts). Name the control first, then add at most one line
  about its state. Add one when an icon stands alone, when text can be cut off, or when only a color
  says something. Give a large element `data-tip-at="pointer"`, so that its tooltip is near. It
  shows only when it says more than the element does, so do not check for cut-off text yourself.
  Keep the accessible name, because screen readers do not get the tooltip.
- Take a hotkey from [commands.ts](../src/ui/commands.ts), never from a literal. Use `commandTip`
  for the tooltip of a control that has one, and `keyHints` to draw the keys anywhere else. It draws
  a symbol only for keys whose symbol most people know.
- Give an element a right-click menu with `menuFor` in views and `setMenu` in code that builds DOM
  nodes. Both are in [contextMenu.ts](../src/kit/overlays/contextMenu.ts). Put its actions in
  [ActionMenu.ts](../src/ui/ActionMenu.ts). Offer nothing that cannot be reached another way. Name
  the groups of a long menu, and set groups apart with space.
- Open what the reader needs next to the code in the area beside the diff, not in a dialog. Only a
  picture opens over the page, with `enlarge` in
  [enlargedPicture.ts](../src/kit/overlays/enlargedPicture.ts).
  [ADR 0041](./adr/0041-area-beside-the-diff.md) says how it works.
- Style a class. Only [base.css](../src/kit/style/base.css) styles bare tags.
- Style a state through its attribute, such as `[aria-pressed='true']`, not through another class.
- Nest a control's states and parts inside its class, one level deep.
- Use inline styles only for sizes and positions that code calculates.
- Take row heights from [rowHeights.ts](../src/kit/style/rowHeights.ts), and the height of a line of
  code from `lineHeight` in [codeStyle.ts](../src/kit/style/codeStyle.ts), because the reader picks
  its size.
- Draw code under review with `--font-source` and `--text-source`. Use `--font-mono` for anything
  else, such as a key or a pattern. The reader changes only the first.

## Motion

Changes appear at once. Only dialogs, the blur behind them and another review that opens fade. Never
delay input, and never animate navigation, scrolling or layout. Only rows that make room for a
dragged file slide. The dog of the logo sniffs while another branch or base loads. That, and motion
that is only for fun, stays off with reduced motion. [ADR 0029](./adr/0029-motion.md) says why.

## Add something new

- **A color**: first look for a token with the same purpose. Otherwise add one to every theme and
  color scheme, named for its purpose. List it in [themeProblems.ts](../scripts/themeProblems.ts),
  with its backgrounds if it colors text.
- **A syntax theme**: add its name to [choices.ts](../src/core/choices/choices.ts) and a light and a
  dark block to theme.css. Set only the text of code. When the check says a color is hard to read,
  move it toward black or white and keep its hue.
- **A size**: use the nearest token. Add one only when a design needs it in several places.
- **A control**: put its function and its CSS file side by side in `src/kit/controls/`, or in
  `src/kit/overlays/` when it opens over the page. Then import the CSS in
  [renderer.css](../src/app/renderer.css). Use an unstyled component from `effect/ui/kit` when one
  fits. Keep variants in a plain table, as in [button.ts](../src/kit/controls/button.ts). Show its
  states in the [UI library](./development.md#see-the-components).
- **A library that draws in a shadow DOM**: map its variables to tokens, as
  [viewport.css](../src/ui/DiffView/viewport.css) does for the diff.

## Never

- Add Tailwind, another styling library or a style preprocessor.
- Use the `title` attribute for a tooltip.
- Put colors, sizes or library themes in TypeScript.
- Let a theme change anything but colors.
