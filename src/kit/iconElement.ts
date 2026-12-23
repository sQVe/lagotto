import type { Html } from 'effect/ui/html';

const svg = 'http://www.w3.org/2000/svg';
const box = '0 0 24 24';

/** An icon for views. */
export const drawIcon = <M>(
  h: Html.H<M>,
  lines: string,
): Html.SvgElement<M, never, SVGSVGElement, 'svg'> =>
  h.svg.attr('viewBox', box).attr('aria-hidden', 'true').children(h.path.attr('d', lines));

/** An icon for code that builds DOM nodes. */
export const iconElement = (lines: string): SVGSVGElement => {
  const icon = document.createElementNS(svg, 'svg');
  const path = document.createElementNS(svg, 'path');

  icon.setAttribute('viewBox', box);
  icon.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', lines);
  icon.append(path);

  return icon;
};
