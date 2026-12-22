const svg = 'http://www.w3.org/2000/svg';

/** An icon for code that builds DOM nodes. Screen readers skip it. */
export const iconElement = (lines: string): SVGSVGElement => {
  const icon = document.createElementNS(svg, 'svg');
  const path = document.createElementNS(svg, 'path');

  icon.setAttribute('viewBox', '0 0 16 16');
  icon.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', lines);
  icon.append(path);

  return icon;
};
