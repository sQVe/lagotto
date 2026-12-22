const channels = 4;
const alphaChannel = 3;
const opaque = 255;
// Smooth edges can round differently without looking different.
const tolerance = 8;

/** A color counts only as much as it covers, so a clear pixel has none. */
const readChannel = (data: Uint8ClampedArray, pixel: number, channel: number) => {
  const value = data[pixel + channel] ?? 0;

  return channel === alphaChannel ? value : (value * (data[pixel + alphaChannel] ?? 0)) / opaque;
};

/** Makes each changed pixel opaque and every other one clear. Returns how many changed. */
export const markChanges = (
  before: Uint8ClampedArray,
  after: Uint8ClampedArray,
  mask: Uint8ClampedArray,
): number => {
  let changed = 0;

  for (let pixel = 0; pixel < after.length; pixel += channels) {
    let distance = 0;

    for (let channel = 0; channel < channels; channel++) {
      const change = readChannel(before, pixel, channel) - readChannel(after, pixel, channel);

      distance = Math.max(distance, Math.abs(change));
    }

    const differs = distance > tolerance;

    mask[pixel + alphaChannel] = differs ? opaque : 0;
    changed += Number(differs);
  }

  return changed;
};
