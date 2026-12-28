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

const addPicture = (node: HTMLElement, label: string, ...content: (HTMLElement | string)[]) => {
  const figure = document.createElement('figure');
  const caption = document.createElement('figcaption');
  const frame = document.createElement('div');

  figure.className = 'picture';
  frame.className = 'pictureFrame';
  frame.style.height = pixels(rowHeights.picture);
  caption.textContent = label;
  frame.append(...content);
  figure.append(caption, frame);
  node.append(figure);

  return { figure, caption };
};

// An SVG can be tiny and a photo huge. Small icons need enlarging, and photos need a limit.
const smallest = 400;
const largest = 2048;

/**
 * Draws both images at one scale, so a changed size also shows as a change. The backdrop gets the new
 * image at that scale, to line up with the marks.
 */
const compare = (
  before: HTMLImageElement,
  after: HTMLImageElement,
  backdrop: HTMLCanvasElement,
  canvas: HTMLCanvasElement,
) => {
  const width = Math.max(before.naturalWidth, after.naturalWidth);
  const height = Math.max(before.naturalHeight, after.naturalHeight);
  const longest = Math.max(width, height);
  const scale = Math.min(largest, Math.max(smallest, longest)) / longest;

  for (const target of [backdrop, canvas]) {
    target.width = Math.max(1, Math.round(width * scale));
    target.height = Math.max(1, Math.round(height * scale));
  }

  const faint = backdrop.getContext('2d');
  const context = canvas.getContext('2d', { willReadFrequently: true });

  if (!context || !faint) {
    return undefined;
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

const unavailable = 'Cannot draw this picture.';

const addVersion = (node: HTMLElement, label: string, source: string | undefined) => {
  if (source === undefined) {
    return undefined;
  }

  if (source === '') {
    addPicture(node, label, unavailable);

    return undefined;
  }

  const image = drawImage(source, label);
  const { caption } = addPicture(node, label, image);

  image.addEventListener('error', () => {
    image.replaceWith(unavailable);
  });

  // An SVG scales, so its size in pixels says nothing.
  if (!source.startsWith(svgType)) {
    image.addEventListener('load', () => {
      caption.textContent = label + ' · ' + image.naturalWidth + ' × ' + image.naturalHeight;
      setTip(caption, caption.textContent);
    });
  }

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
  const { figure } = addPicture(node, 'Changed pixels in orange', backdrop, marks);

  backdrop.className = 'pictureBackdrop';

  Promise.all([old.decode(), next.decode()])
    .then(() => {
      if (!signal.aborted && compare(old, next, backdrop, marks) === 0) {
        figure.replaceWith(addNote(describe(old, next)));
      }
    })
    .catch(() => {
      figure.remove();
    });
};
