import { HtmlSubscription } from 'effect/ui/html';

export interface Size {
  readonly width: number;
  readonly height: number;
}

interface Options {
  readonly name: string;
  /** The picture's own size, to draw a small one as large as fits in the window. */
  readonly fillsFrom?: Size;
}

/** Shows a picture over the page, never wider than the window. A long one scrolls. */
export const enlarge = (
  picture: HTMLCanvasElement | HTMLImageElement,
  { name, fillsFrom }: Options,
): void => {
  const dialog = document.createElement('dialog');

  dialog.className = 'enlargedPicture';
  dialog.ariaLabel = name;
  dialog.tabIndex = -1;
  dialog.append(picture);

  if (fillsFrom) {
    const { width, height } = fillsFrom;

    dialog.dataset['fills'] = '';
    picture.style.width = `max(${width}px, min(96vw, 96vh * ${width / height}))`;
  }

  dialog.addEventListener('click', () => {
    dialog.close();
  });

  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      dialog.close();
    }
  });

  document.body.append(dialog);
  dialog.showModal();

  // The hotkeys only know of dialogs that the view opened itself.
  const release = HtmlSubscription.holdModal(dialog);

  dialog.addEventListener('close', () => {
    release();
    dialog.remove();
  });

  // So that the arrow keys scroll a long picture.
  dialog.focus();
};
