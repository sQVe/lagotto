/** Asks for something that a signal can call off. */
export const pageRequest = <A = string>(
  signal: AbortSignal | undefined,
  enqueue: (resolve: (answered: A) => void, reject: (error: unknown) => void) => void,
): Promise<A> => {
  const { promise, resolve, reject } = Promise.withResolvers<A>();

  const cancel = () => {
    reject(new Error('Page evicted'));
  };

  if (signal?.aborted === true) {
    cancel();
  } else {
    signal?.addEventListener('abort', cancel);
    enqueue(resolve, reject);
  }

  return promise.finally(() => signal?.removeEventListener('abort', cancel));
};
