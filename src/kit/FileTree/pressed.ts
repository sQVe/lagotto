/** The section whose heading has the button that an event is about. */
export const pressedHeading = (event: Event): string | undefined => {
  const path = event.composedPath();
  const icon = path.find((target) => target instanceof SVGSVGElement);
  const isButton = icon?.closest('[data-item-section="decoration"]') != null;

  return isButton ? icon.closest<HTMLElement>('[data-button]')?.dataset['button'] : undefined;
};

/** The row that an event is about. */
export const pressedRow = (event: Event): HTMLElement | undefined =>
  event
    .composedPath()
    .filter((target) => target instanceof HTMLElement)
    .find((target) => target.dataset['itemPath'] !== undefined);
