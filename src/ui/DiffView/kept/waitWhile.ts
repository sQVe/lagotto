/** How long a newer review can take to draw before it shows anyway, in milliseconds. */
export const readyLimit = 2000;
/** How long a review that opens stays empty. What is slower says that it loads. */
export const drawnLimit = 1000;
const readyStep = 16;

const waitForStep = () =>
  new Promise((resolve) => {
    setTimeout(resolve, readyStep);
  });

/** Checks again every few milliseconds, until it is over or the review closes. */
export const waitWhile = async (isBusy: () => boolean, signal: AbortSignal): Promise<void> => {
  if (!signal.aborted && isBusy()) {
    await waitForStep();
    await waitWhile(isBusy, signal);
  }
};
