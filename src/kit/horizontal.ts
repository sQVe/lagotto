export const horizontal = () => {
  const offsets = new Map<string, number>();
  const mounted = new Map<HTMLElement, { key: string; follow: () => void }>();
  const seen = new WeakSet<HTMLElement>();

  return (element: HTMLElement, key: string, signal: AbortSignal): void => {
    if (signal.aborted || mounted.has(element)) {
      return;
    }

    const reused = seen.has(element);

    seen.add(element);
    let restored = 0;

    const follow = () => {
      element.scrollLeft = offsets.get(key) ?? 0;
      restored = element.scrollLeft;
    };

    mounted.set(element, { key, follow });

    // Avoid reading scrollLeft on a first-time zero-offset column, which forces layout.
    if (reused || (offsets.get(key) ?? 0) !== 0) {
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

          return;
        }

        restored = element.scrollLeft;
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
