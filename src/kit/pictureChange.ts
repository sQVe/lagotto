const channels = 4;
const alphaChannel = 3;
const opaque = 255;
// Smooth edges can round differently without looking different.
const tolerance = 8;

/** Makes each changed pixel opaque and every other one clear. Returns how many changed. */
export const markChanges = (
  before: Uint8ClampedArray,
  after: Uint8ClampedArray,
  mask: Uint8ClampedArray,
): number => {
  let changed = 0;

  for (let pixel = 0; pixel < after.length; pixel += channels) {
    let distance = 0;

    for (let channel = pixel; channel < pixel + channels; channel++) {
      distance = Math.max(distance, Math.abs((before[channel] ?? 0) - (after[channel] ?? 0)));
    }

    const differs = distance > tolerance;

    mask[pixel + alphaChannel] = differs ? opaque : 0;
    changed += Number(differs);
  }

  return changed;
};
