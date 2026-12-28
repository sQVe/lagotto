import { enlarge } from '../../../kit/overlays/enlargedPicture.ts';
import type { Size } from '../../../kit/overlays/enlargedPicture.ts';
import { setTip } from '../../../kit/overlays/Tooltip.ts';
import { pixels, rowHeights } from '../../../kit/style/rowHeights.ts';
import type { Row } from './markdown.ts';
import { markChanges } from './pictureChange.ts';
import { hasTooManyParts } from './svgParts.ts';

type Pictures = NonNullable<Row['pictures']>;

export const pictureRow = (before: string | undefined, after: string | undefined): Row => ({
  style: 'image',
  raw: '',
  parts: [],
  start: 0,
  end: 0,
  page: 0,
  editPages: [0],
  changed: true,
  hidden: false,
  pictures: {
    ...(before === undefined ? {} : { before }),
    ...(after === undefined ? {} : { after }),
  },
});

const svgType = 'data:image/svg+xml,';

export const svgAddress = (source: string): string =>
  source === '' || hasTooManyParts(source) ? '' : svgType + encodeURIComponent(source);

/** Uses an image element, where an SVG runs no scripts and loads no other files. */
const drawImage = (address: string, alt: string) => {
  const image = document.createElement('img');

  image.alt = alt;
  image.src = address;

  return image;
};

const addPicture = (node: HTMLElement, label: string, frame: HTMLElement) => {
  const figure = document.createElement('figure');
  const caption = document.createElement('figcaption');

  figure.className = 'picture';
  caption.textContent = label;
  figure.append(caption, frame);
  node.append(figure);

  return { figure, caption };
};

/** A button for a picture. It does nothing until `opens` says how large the picture is. */
const enlarger = (label: string, ...content: HTMLElement[]) => {
  const button = document.createElement('button');

  button.type = 'button';
  button.className = 'pictureFrame';
  button.ariaLabel = 'Enlarge ' + label;
  button.style.height = pixels(rowHeights.picture);
  button.disabled = true;
  button.append(...content);

  return button;
};

/** Gives the button the shape of its picture, also where the row is too narrow for the full height. */
const opens = (
  button: HTMLButtonElement,
  { width, height }: Size,
  copy: () => HTMLCanvasElement | HTMLImageElement,
  name: string,
) => {
  if (width === 0 || height === 0) {
    return;
  }

  button.style.width = pixels((rowHeights.picture * width) / height);
  button.style.height = 'auto';
  button.style.aspectRatio = width + ' / ' + height;
  button.disabled = false;

  button.addEventListener('click', () => {
    enlarge(copy(), { name, fillsFrom: { width, height } });
  });
};

// An SVG can be tiny and a photo huge. Small icons need enlarging, and photos need a limit.
const smallest = 400;
const largest = 2048;

/**
 * Draws both images at one scale, so a changed size also shows as a change. The backdrop gets the new
 * image at that scale, to line up with the marks.
 */
const compare = (
  { width, height }: Size,
  before: HTMLImageElement,
  after: HTMLImageElement,
  backdrop: HTMLCanvasElement,
  canvas: HTMLCanvasElement,
) => {
  const longest = Math.max(width, height);
  const scale = Math.min(largest, Math.max(smallest, longest)) / longest;

  for (const target of [backdrop, canvas]) {
    target.width = Math.max(1, Math.round(width * scale));
    target.height = Math.max(1, Math.round(height * scale));
  }

  const faint = backdrop.getContext('2d');
  const context = canvas.getContext('2d', { willReadFrequently: true });

  if (!context || !faint) {
    throw new Error('Cannot draw on a canvas');
  }

  const draw = (target: CanvasRenderingContext2D, image: HTMLImageElement) => {
    target.clearRect(0, 0, canvas.width, canvas.height);
    target.drawImage(image, 0, 0, image.naturalWidth * scale, image.naturalHeight * scale);
  };

  const read = (image: HTMLImageElement) => {
    draw(context, image);

    return context.getImageData(0, 0, canvas.width, canvas.height);
  };

  const old = read(before);
  const next = read(after);
  const mask = context.createImageData(canvas.width, canvas.height);
  const changed = markChanges(old.data, next.data, mask.data);

  draw(faint, after);
  context.putImageData(mask, 0, 0);
  context.globalCompositeOperation = 'source-in';
  context.fillStyle = getComputedStyle(canvas).color;
  context.fillRect(0, 0, canvas.width, canvas.height);

  return changed;
};

/** The marks on the faint picture, as one picture. */
const joinMarks = (backdrop: HTMLCanvasElement, marks: HTMLCanvasElement) => {
  const joined = document.createElement('canvas');

  joined.width = marks.width;
  joined.height = marks.height;

  const context = joined.getContext('2d');

  if (context) {
    context.globalAlpha = Number(getComputedStyle(backdrop).opacity);
    context.drawImage(backdrop, 0, 0);
    context.globalAlpha = 1;
    context.drawImage(marks, 0, 0);
  }

  return joined;
};

const describe = (before: HTMLImageElement, after: HTMLImageElement) => {
  if (before.src === after.src) {
    return 'The picture is unchanged.';
  }

  const resized =
    before.naturalWidth !== after.naturalWidth || before.naturalHeight !== after.naturalHeight;

  return resized
    ? 'No difference found apart from the size.'
    : 'No visible difference found, but the file differs.';
};

const addNote = (text: string) => {
  const note = document.createElement('p');

  note.className = 'pictureNote';
  note.textContent = text;

  return note;
};

const unavailable = () => {
  const frame = document.createElement('div');

  frame.className = 'pictureFrame';
  frame.textContent = 'Cannot draw this picture.';

  return frame;
};

const addVersion = (node: HTMLElement, label: string, source: string | undefined) => {
  if (source === undefined) {
    return undefined;
  }

  if (source === '') {
    addPicture(node, label, unavailable());

    return undefined;
  }

  const image = drawImage(source, label);
  const frame = enlarger(label, image);
  const { figure, caption } = addPicture(node, label, frame);

  image.addEventListener('error', () => {
    figure.replaceChildren(caption, unavailable());
  });

  image.addEventListener('load', () => {
    const size = { width: image.naturalWidth, height: image.naturalHeight };

    opens(frame, size, () => drawImage(source, label), label);

    // An SVG scales, so its size in pixels says nothing.
    if (!source.startsWith(svgType)) {
      caption.textContent = label + ' · ' + size.width + ' × ' + size.height;
      setTip(caption, caption.textContent);
    }
  });

  return image;
};

export const renderPictures = (
  node: HTMLElement,
  { before, after }: Pictures,
  signal: AbortSignal,
): void => {
  node.style.height = pixels(rowHeights.image);
  const old = addVersion(node, 'Before', before);
  const next = addVersion(node, 'After', after);

  if (!old || !next) {
    return;
  }

  const backdrop = document.createElement('canvas');
  const marks = document.createElement('canvas');
  const label = 'Changed pixels in orange';
  const frame = enlarger(label, backdrop, marks);
  const { figure } = addPicture(node, label, frame);

  backdrop.className = 'pictureBackdrop';

  Promise.all([old.decode(), next.decode()])
    .then(() => {
      if (signal.aborted) {
        return;
      }

      const size = {
        width: Math.max(old.naturalWidth, next.naturalWidth),
        height: Math.max(old.naturalHeight, next.naturalHeight),
      };

      if (compare(size, old, next, backdrop, marks) === 0) {
        figure.replaceWith(addNote(describe(old, next)));

        return;
      }

      opens(frame, size, () => joinMarks(backdrop, marks), label);
    })
    .catch(() => {
      figure.remove();
    });
};
