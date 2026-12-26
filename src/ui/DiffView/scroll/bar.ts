import { pixels } from '../../../kit/style/rowHeights.ts';

const shortest = 32;

/** Draws a scrollbar as high as the pane. The one of the browser starts below the header. */
export const scrollBar = (
  node: HTMLElement,
  content: HTMLElement,
  signal: AbortSignal,
): HTMLElement => {
  const bar = document.createElement('div');
  const thumb = document.createElement('div');
  let room = 0;
  let hidden = 0;
  let grabbed: number | undefined;

  bar.className = 'scrollBar';
  bar.setAttribute('aria-hidden', 'true');
  bar.append(thumb);

  const draw = () => {
    const top = hidden > 0 ? (node.scrollTop / hidden) * room : 0;

    thumb.style.transform = 'translateY(' + pixels(top) + ')';
  };

  const measure = () => {
    const { clientHeight, scrollHeight } = node;
    const height = Math.max(shortest, (bar.clientHeight * clientHeight) / scrollHeight);

    hidden = scrollHeight - clientHeight;
    room = Math.max(0, bar.clientHeight - height);
    bar.toggleAttribute('data-idle', hidden <= 0);
    thumb.style.height = pixels(height);
    draw();
  };

  const move = ({ clientY }: PointerEvent) => {
    if (grabbed !== undefined && room > 0) {
      const top = clientY - bar.getBoundingClientRect().top - grabbed;

      node.scrollTop = (top / room) * hidden;
    }
  };

  const release = () => {
    grabbed = undefined;
    bar.removeAttribute('data-held');
  };

  bar.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== 0) {
        return;
      }

      const { top, bottom, height } = thumb.getBoundingClientRect();
      const isOnThumb = event.clientY >= top && event.clientY <= bottom;

      grabbed = isOnThumb ? event.clientY - top : height / 2;
      bar.setPointerCapture(event.pointerId);
      bar.toggleAttribute('data-held', true);
      move(event);
    },
    { signal },
  );

  bar.addEventListener('pointermove', move, { signal });
  bar.addEventListener('lostpointercapture', release, { signal });

  // Keeps the focus where it is.
  bar.addEventListener(
    'mousedown',
    (event) => {
      event.preventDefault();
    },
    { signal },
  );

  node.addEventListener('scroll', draw, { signal, passive: true });

  const observer = new ResizeObserver(measure);

  for (const element of [node, content, bar]) {
    observer.observe(element);
  }

  signal.addEventListener('abort', () => {
    observer.disconnect();
  });

  return bar;
};
