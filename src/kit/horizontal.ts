export const horizontal = () => {
  const offsets = new Map<string, number>();
  const mounted = new Map<HTMLElement, { key: string; follow: () => void }>();
  const known = new WeakMap<HTMLElement, number>();

  return (element: HTMLElement, key: string, signal: AbortSignal): void => {
    if (signal.aborted || mounted.has(element)) {
      return;
    }

    let restored = known.get(element) ?? 0;

    const follow = () => {
      element.scrollLeft = offsets.get(key) ?? 0;
      restored = element.scrollLeft;
      known.set(element, restored);
    };

    mounted.set(element, { key, follow });

    // Reading scrollLeft on a freshly inserted shadow DOM column forces a synchronous layout.
    if ((offsets.get(key) ?? 0) !== restored) {
      follow();
    }

    element.addEventListener(
      'scroll',
      () => {
        if (element.scrollLeft === restored) {
          return;
        }

        // Widening a short page can clamp its offset without a pan.
        const maximum = element.scrollWidth - element.clientWidth;

        const desired = offsets.get(key) ?? 0;

        if (desired > maximum && element.scrollLeft >= maximum - 1) {
          restored = element.scrollLeft;
          known.set(element, restored);

          return;
        }

        restored = element.scrollLeft;
        known.set(element, restored);
        offsets.set(key, restored);

        for (const [other, group] of mounted) {
          if (group.key === key && other !== element) {
            group.follow();
          }
        }
      },
      { signal },
    );

    signal.addEventListener(
      'abort',
      () => {
        mounted.delete(element);
      },
      { once: true },
    );
  };
};
