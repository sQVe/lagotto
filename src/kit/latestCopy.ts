let latest = 0;

/**
 * Says whether it was written. Fails like the copy it is given, unless a newer copy has started
 * since.
 */
export const latestCopy = async (written: Promise<void>): Promise<boolean> => {
  latest++;

  const attempt = latest;

  try {
    await written;

    return true;
  } catch (error) {
    if (attempt === latest) {
      throw error;
    }

    return false;
  }
};
