import { WidgetType } from '@codemirror/view';

import { iconElement } from '../../../../kit/icons/iconElement.ts';
import { icons } from '../../../../kit/icons/icons.ts';
import { enlarge } from '../../../../kit/overlays/enlargedPicture.ts';
import { setTip } from '../../../../kit/overlays/Tooltip.ts';

/** Reads an attached picture as an address for the page. */
export type ReadPicture = (path: string) => Promise<string>;

interface Attached {
  readonly path: string;
  readonly name: string;
  readonly isPicture: boolean;
}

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
        const large = document.createElement('img');

        large.src = address;
        large.alt = name;
        enlarge(large, { name });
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
