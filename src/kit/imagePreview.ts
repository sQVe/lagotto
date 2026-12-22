import type { Row } from './markdown.ts';
import { markChanges } from './pictureChange.ts';
import { pixels, rowHeights } from './rowHeights.ts';

type Pictures = NonNullable<Row['pictures']>;

export const pictureRow = (before: string, after: string): Row => ({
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
    ...(before === '' ? {} : { before }),
    ...(after === '' ? {} : { after }),
  },
});

const svgType = 'data:image/svg+xml,';

export const svgAddress = (source: string): string =>
  source === '' ? '' : svgType + encodeURIComponent(source);

/** Uses an image element, where an SVG runs no scripts and loads no other files. */
const drawImage = (address: string, alt: string) => {
  const image = document.createElement('img');

  image.alt = alt;
  image.src = address;

  return image;
};

const addPicture = (node: HTMLElement, label: string, ...content: HTMLElement[]) => {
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

/** Draws both images at one scale, so a changed size also shows as a change. */
const compare = (before: HTMLImageElement, after: HTMLImageElement, canvas: HTMLCanvasElement) => {
  const width = Math.max(before.naturalWidth, after.naturalWidth);
  const height = Math.max(before.naturalHeight, after.naturalHeight);
  const longest = Math.max(width, height);
  const scale = Math.min(largest, Math.max(smallest, longest)) / longest;

  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true });

  if (!context) {
    return undefined;
  }

  const read = (image: HTMLImageElement) => {
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, image.naturalWidth * scale, image.naturalHeight * scale);

    return context.getImageData(0, 0, canvas.width, canvas.height);
  };

  const old = read(before);
  const next = read(after);
  const mask = context.createImageData(canvas.width, canvas.height);
  const changed = markChanges(old.data, next.data, mask.data);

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
    ? 'Only the size of the picture changed.'
    : 'No visible change, but the file differs.';
};

const addNote = (text: string) => {
  const note = document.createElement('p');

  note.className = 'pictureNote';
  note.textContent = text;

  return note;
};

export const renderPictures = (node: HTMLElement, { before, after }: Pictures): void => {
  node.style.height = pixels(rowHeights.image);
  const images: HTMLImageElement[] = [];

  for (const [label, source] of [
    ['Before', before],
    ['After', after],
  ] as const) {
    if (source === undefined) {
      continue;
    }

    const image = drawImage(source, label);

    image.addEventListener('error', () => {
      image.replaceWith('Cannot draw this picture.');
    });

    images.push(image);
    const { caption } = addPicture(node, label, image);

    // An SVG scales, so its size in pixels says nothing.
    if (!source.startsWith(svgType)) {
      image.addEventListener('load', () => {
        caption.textContent = label + ' · ' + image.naturalWidth + ' × ' + image.naturalHeight;
      });
    }
  }

  const [old, next] = images;

  if (!old || !next || after === undefined) {
    return;
  }

  const canvas = document.createElement('canvas');
  const { figure } = addPicture(node, 'Changed pixels in orange', drawImage(after, ''), canvas);

  figure.classList.add('pictureChanges');

  Promise.all([old.decode(), next.decode()])
    .then(() => {
      if (compare(old, next, canvas) === 0) {
        figure.replaceWith(addNote(describe(old, next)));
      }
    })
    .catch(() => {
      figure.remove();
    });
};
