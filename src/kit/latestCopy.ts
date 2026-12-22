let latest = 0;

/** Fails like the copy it is given, unless a newer copy has started since. */
export const latestCopy = async (written: Promise<void>): Promise<void> => {
  latest++;

  const attempt = latest;

  try {
    await written;
  } catch (error) {
    if (attempt === latest) {
      throw error;
    }
  }
};
