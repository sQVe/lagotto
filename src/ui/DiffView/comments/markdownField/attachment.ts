import { WidgetType } from '@codemirror/view';
import { HtmlSubscription } from 'effect/ui/html';

import { iconElement } from '../../../../kit/icons/iconElement.ts';
import { icons } from '../../../../kit/icons/icons.ts';
import { setTip } from '../../../../kit/overlays/Tooltip.ts';

/** Reads an attached picture as an address for the page. */
export type ReadPicture = (path: string) => Promise<string>;

interface Attached {
  readonly path: string;
  readonly name: string;
  readonly isPicture: boolean;
}

/** Shows a picture in its own size, or as wide as the window. A long one scrolls. */
const enlarge = (address: string, name: string) => {
  const dialog = document.createElement('dialog');
  const image = document.createElement('img');

  dialog.className = 'enlargedPicture';
  dialog.ariaLabel = name;
  dialog.tabIndex = -1;
  image.src = address;
  image.alt = name;
  dialog.append(image);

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

const chip = (name: string) => {
  const element = document.createElement('span');

  element.className = 'markdownFile';
  element.append(iconElement(icons.file), name);

  return element;
};

/** An attached file in the text of a comment. */
export class Attachment extends WidgetType {
  readonly #attached: Attached;
  readonly #readPicture: ReadPicture;

  constructor(attached: Attached, readPicture: ReadPicture) {
    super();
    this.#attached = attached;
    this.#readPicture = readPicture;
  }

  override eq(other: WidgetType): boolean {
    const { path, isPicture } = this.#attached;

    return (
      other instanceof Attachment &&
      other.#attached.path === path &&
      other.#attached.isPicture === isPicture
    );
  }

  override toDOM(): HTMLElement {
    const { path, name, isPicture } = this.#attached;

    if (!isPicture) {
      const file = chip(name);

      setTip(file, path);

      return file;
    }

    // The field keeps hold of this element, so only what is in it can change.
    const place = document.createElement('span');
    const button = document.createElement('button');

    place.append(button);
    button.type = 'button';
    button.className = 'markdownPicture';
    button.ariaLabel = 'Enlarge ' + name;
    setTip(button, name);

    const show = (address: string) => {
      const image = document.createElement('img');

      image.src = address;
      image.alt = name;
      button.append(image);

      button.addEventListener('click', () => {
        enlarge(address, name);
      });
    };

    this.#readPicture(path)
      .then(show)
      .catch(() => {
        const missing = chip(name);

        setTip(missing, 'Lagotto cannot open ' + path);
        place.replaceChildren(missing);
      });

    return place;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}
