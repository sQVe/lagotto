import { Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { Html, HtmlCommand } from 'effect/ui/html';

export const LogoMessage = UiSchema.TaggedEnum({
  ClickedLogo: {},
  CompletedSniff: {},
});

const drawing = new URL('../../assets/icons/lagotto.svg?no-inline', import.meta.url).href;
const viewBox = '0 0 590 590';
const Dog = Html.ref('Dog', 'svg');

/** The dog on its tile, in an `svg` with the class `logo`. */
const drawDog = <M>(h: Html.H<M>) => [
  h.use.attr('href', drawing + '#tile-color'),
  h.g
    .class('logoHead')
    .children(
      h.use.attr('href', drawing + '#head'),
      h.use.class('logoNose').attr('href', drawing + '#nose'),
    ),
];

/** The dog that sniffs for what the reader waits for, beside words that say what that is. */
export const drawSniffingDog = <M>(h: Html.H<M>): Html.SvgElement<M, never, SVGSVGElement, 'svg'> =>
  h.svg
    .class('logo', 'sniffer')
    .attr('viewBox', viewBox)
    .attr('aria-hidden', 'true')
    .children(...drawDog(h));

/** The dog sniffs when clicked. That is only for fun, so it is an image and not a button. */
export const Logo = Html.component({
  name: 'Logo',
  model: Schema.Struct({ sniffing: Schema.Boolean }),
  message: LogoMessage,
}).make({
  init: () => ({ sniffing: false }),
  update: {
    ClickedLogo: (context) =>
      context.model.sniffing
        ? context.model
        : context
            .set({ sniffing: true })
            .run(HtmlCommand.waitForAnimations(Dog, () => LogoMessage.CompletedSniff())),
    CompletedSniff: () => ({ sniffing: false }),
  },
  view: (h, model) => {
    const sniffing = model.sniffing ? '' : undefined;

    return h.svg
      .class('logo')
      .ref(Dog)
      .attr('viewBox', viewBox)
      .attr('role', 'img')
      .attr('aria-label', 'Lagotto')
      .attr('data-sniffing', sniffing)
      .on('click', LogoMessage.ClickedLogo())
      .children(...drawDog(h));
  },
});
